# Hiretrack — Integrated ATS with AI resume parsing, automated rounds & offers

This is the **integration of two projects** into one automated applicant-tracking
system:

1. **Hiretrack** (`backend/` + `frontend/`) — a full ATS: auth & roles, jobs with
   structured JDs, a drag-and-drop pipeline, public application form, interview
   scheduling, scorecards, and in-app notifications. (Node/Express + Prisma +
   React.)
2. **Resume-ATS-API** (`parser-service/`) — a high-quality resume parser that
   extracts **structured data** (skills, work history vs. internships, and
   *accurately computed* years of experience) using an LLM, with a
   dependency-free heuristic fallback. (Python/FastAPI.)

On top of the integration, three things were added and **fully automated**:

- **AI-driven matching** — resume -> structured data -> JD match score.
- **Interview-round limits** — each job caps the number of rounds; the system
  drives an automated outcome once the cap is reached.
- **Offer-letter generation** — clearing the final round auto-generates a
  ready-to-send offer letter.

---

## Architecture

```
                       +-----------------------------+
  Candidate --apply--> |  frontend (React + Vite)     |
                       +--------------+--------------+
                                      | /api/*  (JWT)        public: /api/public/*
                                      v
                       +-----------------------------+
                       |  backend (Express + Prisma)  |
                       |   routes -> lib -> SQLite     |
                       |                              |
                       |   lib/parserClient.js  ------+--HTTP--> parser-service
                       |   lib/scoring.js  (match)    |          (FastAPI, :8000)
                       |   lib/pipeline.js (automation)|           |- LLM parser (Groq)
                       |   lib/offer.js    (letters)  |           +- heuristic fallback
                       +-----------------------------+
```

The Node backend owns the ATS and orchestration; the Python service is a
stateless parsing microservice it calls over HTTP. **If the parser is down or
slow, the backend automatically falls back** to its built-in rule-based scorer,
so an application is never lost.

---

## The automated flow, end to end

1. **Apply** (`/apply/:jobId`, public) — candidate submits details + resume.
2. **Extract** — the backend pulls text from the file locally (unpdf/mammoth).
3. **Parse** — that text is sent to `parser-service` `/parse`, which returns a
   structured profile: `skills[]`, `work_experience[]`, `internships[]`,
   `total_experience_years`, `technical_experience_years`.
4. **Match** — `scoreFromParsed()` blends three signals into a 0-100 score:
   skill coverage (55%), JD text similarity (30%), experience (15%). Skill
   matching is punctuation/spacing-insensitive (`Node.js` ~= `nodejs`).
   *Falls back to the original `scoreResume()` if no parsed data is available.*
5. **Auto-route** — score >= the job's `scoreThreshold` auto-advances to
   Screening; below is **flagged for review** (never auto-rejected at this
   stage). Stakeholders are notified.
6. **Interview rounds** — schedule an interviewer + time. Scheduling beyond the
   job's `maxInterviewRounds` is blocked. Interviewers submit scorecards.
7. **Automated decision** (`lib/pipeline.js`, runs when a round's feedback is
   complete):

   | Round average | Rounds remaining | Outcome |
   |---|---|---|
   | >= shortlist threshold | yes | **Advance** — notify to schedule next round |
   | >= shortlist threshold | no (cap reached) | **Offer** — auto-generate the letter, move to OFFER |
   | < shortlist threshold | — | **Flag for review** (default) or **auto-reject** if `autoRejectBelow` is on |

8. **Offer** — review/edit the auto-generated letter, attach salary/start date,
   copy or download it, and mark it Sent -> Accepted (which moves the candidate
   to HIRED).

Every automated action is written to the application's activity log and
surfaced as an in-app notification, so the whole pipeline is auditable.

---

## Quick start

**Prerequisites:** Node 18+, Python 3.10+. First run needs internet once
(Prisma downloads a query-engine binary; pip/npm fetch packages).

### Option A — one command
```bash
# from the project root
npm run setup:backend      # install, generate Prisma client, migrate, seed
npm run setup:frontend     # install frontend deps
npm run setup:parser       # create venv + install Python deps
npm run dev                # starts all three services together
```

### Option B — three terminals
```bash
# 1) Parser service  (http://localhost:8000)
cd parser-service
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app:app --reload --port 8000

# 2) Backend  (http://localhost:4000)
cd backend
cp .env.example .env
npm install
npx prisma generate
npx prisma migrate deploy     # or: npx prisma migrate dev
npm run seed
npm run dev

# 3) Frontend  (http://localhost:5173)
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.

### Demo logins (password `password123`)
- `admin@ats.dev` — ADMIN
- `manager@ats.dev` — HIRING_MANAGER
- `lena@ats.dev` — HIRING_MANAGER (use as an interviewer)

### Try it
1. Sign in, open **Senior Frontend Engineer** (max rounds = 2), **Copy apply link**.
2. Open the link in a new tab, submit with a resume mentioning React/TypeScript/
   Node/GraphQL -> it parses, scores, auto-advances, and notifies the team.
3. Open the candidate card -> see the **match breakdown** and the **Parsed
   resume** panel (skills + experience from the parser service).
4. Schedule round 1, submit a scorecard >= 70 -> "schedule round 2" prompt.
5. Schedule round 2, submit >= 70 -> **offer letter auto-generates** in the Offer
   panel. Add a salary, regenerate, download, and mark Accepted -> candidate
   moves to **Hired**.

---

## Enabling the LLM parser

By default the parser runs in **heuristic-fallback** mode (no account needed).
To switch on the high-quality LLM extraction:

```bash
cd parser-service
echo 'GROQ_API_KEY=your_key_here' > .env
pip install groq            # already in requirements.txt
```

The `/health` endpoint reports `{"llm": true}` when it's active, and the
backend's `/api/parser-health` surfaces the same. No backend changes needed —
the parsed-data contract is identical either way.

---

## What changed vs. the originals

**Backend (new files):**
- `lib/parserClient.js` — fault-tolerant HTTP client for the parser service.
- `lib/pipeline.js` — the automation engine (round limits, advance, auto-offer,
  flag/reject).
- `lib/offer.js` — offer-letter rendering.
- `routes/offers.js` — generate / status / download endpoints.

**Backend (changed):**
- `scoring.js` — added `scoreFromParsed()` (structured-data scoring).
- `routes/public.js` — apply flow now parses via the service and scores from
  structured data, with fallback.
- `routes/interviews.js` — scorecard completion now delegates to the automation
  engine.
- `routes/applications.js` — enforces the round cap; returns offer + parsed data.
- `prisma/schema.prisma` — `Job.maxInterviewRounds`, `Job.autoRejectBelow`,
  `Candidate.parsedData`, `Candidate.parserSource`, and the `Offer` model.
  (Migration: `prisma/migrations/20260619090000_integrate_parser_rounds_offers`.)

**Frontend (changed):**
- `Jobs.jsx` — max-rounds and auto-reject controls in the new-role form.
- `ApplicationDrawer.jsx` — Parsed-resume panel, round-aware scheduling,
  automation-aware decision banner, and the full Offer panel.

**Parser service (changed):**
- `app.py` — added CORS, `/health`, and a text-only `/parse` endpoint.
- `services/resume_parser.py` — Groq is now optional; falls back to heuristics.
- `services/fallback_parser.py` — new dependency-free parser.

---

## Responsible-use notes

Automated hiring decisions carry fairness and legal weight. This build keeps
those guardrails on purpose:

- **No auto-reject by default.** Below-threshold candidates are flagged for a
  human. `autoRejectBelow` is opt-in per job.
- **The final offer is always sent by a person.** Letters are generated and
  stored as drafts; a recruiter reviews, edits, and sends.
- **Everything automated is logged** in the activity trail and notified in-app.
- **Scoring is explainable** — every score has a visible breakdown.

Review the thresholds, round caps, and matching weights for your context before
relying on them, and have the resume parser's output spot-checked by a human,
especially in fallback mode.

---

## Moving to PostgreSQL
Switch the datasource in `backend/prisma/schema.prisma` to `postgresql`, set
`DATABASE_URL`, and re-run `npx prisma migrate dev`. No app code changes.
