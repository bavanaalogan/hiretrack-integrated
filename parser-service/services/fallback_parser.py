"""
Dependency-free heuristic resume parser.

This is the *fallback* used when no GROQ_API_KEY is configured (or the LLM
call fails). It will never be as good as the LLM extractor, but it keeps the
whole pipeline runnable end-to-end with zero external dependencies — which
matters for local development, CI, and demos.

It produces the *same JSON shape* as services/resume_parser.py so the rest of
the pipeline (experience_calculator, the Node matcher) doesn't care which
parser ran.
"""

import re
from datetime import datetime

# A compact, extendable technical-skill vocabulary. Matching is word-boundary,
# case-insensitive. Tokens with special characters (c++, c#, node.js) are
# handled explicitly.
SKILL_VOCAB = [
    "python", "java", "javascript", "typescript", "c++", "c#", "c",
    "go", "golang", "rust", "ruby", "php", "swift", "kotlin", "scala",
    "react", "react.js", "next.js", "vue", "vue.js", "angular", "svelte",
    "node.js", "node", "express", "django", "flask", "fastapi", "spring",
    "rails", "laravel", ".net", "graphql", "rest", "grpc",
    "html", "css", "sass", "tailwind", "bootstrap",
    "sql", "postgresql", "postgres", "mysql", "sqlite", "mongodb", "redis",
    "elasticsearch", "dynamodb", "cassandra", "oracle",
    "aws", "azure", "gcp", "google cloud", "docker", "kubernetes", "k8s",
    "terraform", "ansible", "jenkins", "github actions", "gitlab ci",
    "ci/cd", "linux", "bash", "nginx",
    "pandas", "numpy", "scikit-learn", "sklearn", "tensorflow", "pytorch",
    "keras", "spark", "hadoop", "kafka", "airflow", "tableau", "power bi",
    "machine learning", "deep learning", "nlp", "computer vision",
    "git", "jira", "agile", "scrum", "figma", "prototyping",
    "design systems", "selenium", "cypress", "pytest", "junit",
]

INTERN_RE = re.compile(r"\b(intern|internship|trainee)\b", re.I)
EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}")
PHONE_RE = re.compile(r"(\+?\d[\d\s\-().]{7,}\d)")
LINKEDIN_RE = re.compile(r"(https?://)?(www\.)?linkedin\.com/[^\s,)]+", re.I)
GITHUB_RE = re.compile(r"(https?://)?(www\.)?github\.com/[^\s,)]+", re.I)

# "Jan 2020", "2020-06", "06/2020", "2020"
MONTHS = {
    "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
    "jul": 7, "aug": 8, "sep": 9, "sept": 9, "oct": 10, "nov": 11, "dec": 12,
}


def _norm_date(token):
    """Best-effort normalize a date-ish token to YYYY-MM or YYYY or None."""
    if not token:
        return None
    token = token.strip().lower()
    if token in ("present", "current", "now", "ongoing"):
        return None  # signals currently_working upstream

    m = re.match(r"(\d{4})[-/](\d{1,2})", token)
    if m:
        return f"{m.group(1)}-{int(m.group(2)):02d}"
    m = re.match(r"(\d{1,2})[-/](\d{4})", token)
    if m:
        return f"{m.group(2)}-{int(m.group(1)):02d}"
    m = re.match(r"([a-z]{3,4})[a-z]*\.?\s+(\d{4})", token)
    if m and m.group(1)[:3] in MONTHS:
        return f"{m.group(2)}-{MONTHS[m.group(1)[:3]]:02d}"
    m = re.match(r"(\d{4})", token)
    if m:
        return m.group(1)
    return None


def _extract_skills(text):
    low = text.lower()
    found = []
    for skill in SKILL_VOCAB:
        s = skill.lower()
        esc = re.escape(s)
        # Left boundary: start or a non-(alnum/+/#) char.
        # Right boundary: end or a char that isn't alnum — but for skills that
        # themselves end in a special char (c++, c#, node.js) we don't want a
        # following letter/digit. A trailing '.' (end of sentence) is fine.
        if s and s[-1].isalnum():
            right = r"(?![a-z0-9+#])"  # not followed by an alnum/+/# (so "aws." and "aws," match, "awsx" doesn't)
        else:
            right = r"(?![a-z0-9])"
        left = r"(?:^|[^a-z0-9+#])"
        if re.search(rf"{left}{esc}{right}", low):
            found.append(skill)
    # De-dup while preserving order.
    seen = set()
    out = []
    for s in found:
        if s not in seen:
            seen.add(s)
            out.append(s)
    return out


def _extract_experience_blocks(text):
    """
    Very rough experience extraction: find lines that contain a date range,
    and split them into work_experience vs internships based on keywords.
    The LLM parser does this far better — this just keeps numbers flowing.
    """
    work, interns = [], []
    range_re = re.compile(
        r"([A-Za-z]{3,9}\.?\s*\d{4}|\d{1,2}[-/]\d{4}|\d{4}[-/]\d{1,2}|\d{4})"
        r"\s*(?:-|–|—|to)\s*"
        r"([A-Za-z]{3,9}\.?\s*\d{4}|\d{1,2}[-/]\d{4}|\d{4}[-/]\d{1,2}|\d{4}|present|current|now)",
        re.I,
    )
    for line in text.splitlines():
        m = range_re.search(line)
        if not m:
            continue
        start = _norm_date(m.group(1))
        end_raw = m.group(2)
        currently = end_raw.strip().lower() in ("present", "current", "now")
        end = None if currently else _norm_date(end_raw)
        if not start:
            continue
        entry = {
            "company": "",
            "role": line[: m.start()].strip(" -–—|,") or "",
            "start_date": start,
            "end_date": end,
            "currently_working": currently,
            # Heuristic: assume technical unless the line screams otherwise.
            "is_technical_role": not re.search(
                r"\b(sales|marketing|hr|account|finance|recruit)\b", line, re.I
            ),
        }
        (interns if INTERN_RE.search(line) else work).append(entry)
    return work, interns


def heuristic_parse(text: str) -> dict:
    """Parse resume text into the canonical schema without any LLM."""
    email = EMAIL_RE.search(text)
    phone = PHONE_RE.search(text)
    linkedin = LINKEDIN_RE.search(text)
    github = GITHUB_RE.search(text)

    # Name: first non-empty line that isn't an email/phone/url is a decent guess.
    name = ""
    for line in text.splitlines():
        s = line.strip()
        if s and not EMAIL_RE.search(s) and not PHONE_RE.search(s) and "http" not in s.lower():
            name = s
            break

    work, interns = _extract_experience_blocks(text)

    return {
        "name": name,
        "email": email.group(0) if email else "",
        "phone": phone.group(0).strip() if phone else "",
        "linkedin": linkedin.group(0) if linkedin else "",
        "github": github.group(0) if github else "",
        "skills": _extract_skills(text),
        "education": [],
        "certifications": [],
        "projects": [],
        "work_experience": work,
        "internships": interns,
        "_parser": "heuristic-fallback",
    }
