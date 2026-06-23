import os
import logging
import uuid

from fastapi import FastAPI, UploadFile, File, Request, HTTPException
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.templating import Jinja2Templates
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from extractors.pdf_extractor import extract_pdf_text, PDFExtractionError
from extractors.docx_extractor import extract_docx_text, DocxExtractionError
from extractors.file_validator import validate_file, FileValidationError

from services.resume_parser import parse_resume, client as llm_client
from services.experience_calculator import calculate_experience

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="ATS Resume Parser")

# The Node backend (and the browser, for the standalone demo page) call this
# service cross-origin. Allow it. Lock CORS_ORIGINS down in production.
origins = os.getenv("CORS_ORIGINS", "*").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in origins],
    allow_methods=["*"],
    allow_headers=["*"],
)

UPLOAD_DIR = "uploads"
os.makedirs(UPLOAD_DIR, exist_ok=True)

templates = Jinja2Templates(directory="templates")


def _enrich(parsed_resume: dict) -> dict:
    """Add computed experience metrics to a parsed resume (in place)."""
    parsed_resume.setdefault("internships", [])
    experience = calculate_experience(parsed_resume.get("work_experience", []))
    parsed_resume.update(experience)
    return parsed_resume


@app.get("/", response_class=HTMLResponse)
async def home(request: Request):
    return templates.TemplateResponse(request, "index.html")


@app.get("/health")
async def health():
    """Lets the Node backend probe whether the parser (and LLM) are up."""
    return {"ok": True, "llm": llm_client is not None}


@app.post("/extract")
async def extract_resume(file: UploadFile = File(...)):
    """Original endpoint: upload a file -> validated, extracted, parsed, enriched."""
    content = await file.read()

    try:
        file_type = validate_file(file.filename, content)
    except FileValidationError as e:
        raise HTTPException(status_code=400, detail=str(e))

    safe_name = f"{uuid.uuid4().hex}_{file.filename}"
    file_path = os.path.join(UPLOAD_DIR, safe_name)

    try:
        with open(file_path, "wb") as f:
            f.write(content)

        try:
            if file_type == "pdf":
                text = extract_pdf_text(file_path)
            else:
                text = extract_docx_text(file_path)
        except (PDFExtractionError, DocxExtractionError) as e:
            raise HTTPException(status_code=422, detail=str(e))

        parsed_resume = parse_resume(text)
        if "error" in parsed_resume:
            logger.error("Resume parsing failed: %s", parsed_resume)
            return JSONResponse(status_code=502, content=parsed_resume)

        # Return the raw extracted text too — the Node side stores it so the
        # rule-based fallback scorer still has something to work with.
        parsed_resume["raw_text"] = text
        return _enrich(parsed_resume)

    finally:
        if os.path.exists(file_path):
            try:
                os.remove(file_path)
            except OSError as e:
                logger.warning("Could not delete temp file %s: %s", file_path, e)


class ParseTextRequest(BaseModel):
    text: str


@app.post("/parse")
async def parse_text(req: ParseTextRequest):
    """
    Text-only endpoint used by the Node backend, which already extracted the
    resume text itself (via unpdf/mammoth) when the candidate applied. Avoids
    shipping the binary twice and keeps a single extraction path.
    """
    if not req.text or not req.text.strip():
        raise HTTPException(status_code=400, detail="Empty resume text")

    parsed_resume = parse_resume(req.text)
    if "error" in parsed_resume:
        return JSONResponse(status_code=502, content=parsed_resume)

    return _enrich(parsed_resume)
