import { Router } from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma.js';
import { parseResume } from '../lib/resume.js';
import { scoreResume, scoreFromParsed } from '../lib/scoring.js';
import { parseResumeText, parserSourceOf } from '../lib/parserClient.js';
import { notifyJobStakeholders, buildCandidateEmail } from '../lib/notify.js';

const router = Router();

const UPLOAD_DIR = path.resolve('uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
});

const parseJson = (s, fallback) => {
  try { return JSON.parse(s); } catch { return fallback; }
};

// Public job info for the application form.
router.get('/jobs/:id', async (req, res) => {
  const job = await prisma.job.findUnique({
    where: { id: req.params.id },
    select: { id: true, title: true, department: true, location: true, description: true, status: true },
  });
  if (!job || job.status === 'CLOSED') return res.status(404).json({ error: 'This role is not accepting applications.' });
  res.json(job);
});

// Candidate applies: details + resume -> parsed, scored, routed.
router.post('/jobs/:id/apply', upload.single('resume'), async (req, res) => {
  const { name, email, phone } = req.body;
  if (!name || !email) return res.status(400).json({ error: 'Name and email are required.' });

  const job = await prisma.job.findUnique({ where: { id: req.params.id } });
  if (!job || job.status === 'CLOSED') return res.status(404).json({ error: 'This role is not accepting applications.' });

  // Parse the resume (if provided) and persist the file.
  let resumeText = '';
  let resumeUrl = null;
  if (req.file) {
    resumeText = await parseResume(req.file.buffer, req.file.originalname);
    const safe = `${Date.now()}-${req.file.originalname.replace(/[^a-zA-Z0-9.]/g, '_')}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, safe), req.file.buffer);
    resumeUrl = `/uploads/${safe}`;
  }

  // Send the extracted text to the parser microservice for structured data
  // (skills list + accurate experience years). Returns null if it's down — we
  // simply fall back to the local rule-based scorer in that case.
  const parsed = await parseResumeText(resumeText);
  const parserSource = parserSourceOf(parsed);

  // Find-or-create the candidate by email.
  let candidate = await prisma.candidate.findFirst({ where: { email } });
  if (candidate) {
    candidate = await prisma.candidate.update({
      where: { id: candidate.id },
      data: {
        name,
        phone,
        resumeText: resumeText || undefined,
        resumeUrl: resumeUrl || undefined,
        parsedData: parsed ? JSON.stringify(parsed) : undefined,
        parserSource: parsed ? parserSource : undefined,
      },
    });
  } else {
    candidate = await prisma.candidate.create({
      data: {
        name,
        email,
        phone,
        resumeText,
        resumeUrl,
        source: 'Careers Page',
        parsedData: parsed ? JSON.stringify(parsed) : null,
        parserSource,
      },
    });
  }

  // Guard against duplicate application to the same job.
  const dupe = await prisma.application.findFirst({ where: { candidateId: candidate.id, jobId: job.id } });
  if (dupe) return res.status(409).json({ error: "You've already applied for this role." });

  // Score: prefer the structured parser output; fall back to local text matching.
  const scoringInput = {
    requiredSkills: parseJson(job.requiredSkills, []),
    niceToHaveSkills: parseJson(job.niceToHaveSkills, []),
    minYearsExperience: job.minYearsExperience,
    jdText: job.description || '',
  };
  const { score, breakdown } = parsed
    ? scoreFromParsed({ parsed, rawText: resumeText, ...scoringInput })
    : scoreResume({ resumeText, ...scoringInput });

  const passes = score >= job.scoreThreshold;
  const stage = passes ? 'SCREENING' : 'APPLIED';

  const application = await prisma.application.create({
    data: {
      candidateId: candidate.id,
      jobId: job.id,
      stage,
      matchScore: score,
      matchBreakdown: JSON.stringify(breakdown),
      flaggedForReview: !passes,
    },
  });

  await prisma.activityLog.create({
    data: {
      applicationId: application.id,
      action: passes ? 'AUTO_ADVANCED' : 'FLAGGED_FOR_REVIEW',
      toStage: stage,
    },
  });

  // Notify the hiring team.
  await notifyJobStakeholders({
    job,
    type: passes ? 'NEW_APPLICANT' : 'FLAGGED',
    message: passes
      ? `${name} applied for ${job.title} and scored ${score}/100 — auto-advanced to Screening.`
      : `${name} applied for ${job.title} and scored ${score}/100 — flagged for manual review.`,
    link: `/jobs/${job.id}`,
  });

  // Candidate email draft (for manual sending).
  const emailDraft = buildCandidateEmail({
    kind: passes ? 'ADVANCED' : 'REVIEW',
    candidateName: name,
    jobTitle: job.title,
  });

  res.status(201).json({
    applicationId: application.id,
    score,
    advanced: passes,
    message: passes
      ? 'Thanks for applying. Your application looks like a strong match and has moved to screening.'
      : 'Thanks for applying. Your application has been received and is under review.',
    emailDraft,
  });
});

export default router;
