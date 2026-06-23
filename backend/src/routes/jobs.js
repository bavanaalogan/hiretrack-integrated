import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { JOB_STATUSES } from '../lib/constants.js';

const router = Router();
router.use(requireAuth);

const jobSchema = z.object({
  title: z.string().min(1),
  department: z.string().optional().nullable(),
  location: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  status: z.enum(['OPEN', 'ON_HOLD', 'CLOSED']).optional(),
  hiringManagerId: z.string().optional().nullable(),
  requiredSkills: z.array(z.string()).optional(),
  niceToHaveSkills: z.array(z.string()).optional(),
  minYearsExperience: z.number().int().min(0).optional(),
  scoreThreshold: z.number().int().min(0).max(100).optional(),
  shortlistThreshold: z.number().int().min(0).max(100).optional(),
});

// Skill arrays are stored as JSON strings (SQLite has no array type).
function toDbData(data) {
  const out = { ...data };
  if (Array.isArray(out.requiredSkills)) out.requiredSkills = JSON.stringify(out.requiredSkills);
  if (Array.isArray(out.niceToHaveSkills)) out.niceToHaveSkills = JSON.stringify(out.niceToHaveSkills);
  return out;
}

function fromDbJob(job) {
  return {
    ...job,
    requiredSkills: JSON.parse(job.requiredSkills || '[]'),
    niceToHaveSkills: JSON.parse(job.niceToHaveSkills || '[]'),
  };
}

// List jobs with a count of active applications.
router.get('/', async (req, res) => {
  const { status } = req.query;
  const jobs = await prisma.job.findMany({
    where: status && JOB_STATUSES.includes(status) ? { status } : undefined,
    orderBy: { createdAt: 'desc' },
    include: {
      hiringManager: { select: { id: true, name: true } },
      _count: { select: { applications: true } },
    },
  });
  res.json(jobs);
});

router.get('/:id', async (req, res) => {
  const job = await prisma.job.findUnique({
    where: { id: req.params.id },
    include: { hiringManager: { select: { id: true, name: true } } },
  });
  if (!job) return res.status(404).json({ error: 'Job not found.' });
  res.json(fromDbJob(job));
});

router.post('/', requireRole('ADMIN', 'RECRUITER'), async (req, res) => {
  const parsed = jobSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'A job needs at least a title.' });
  const job = await prisma.job.create({ data: toDbData(parsed.data) });
  res.status(201).json(fromDbJob(job));
});

router.patch('/:id', requireRole('ADMIN', 'RECRUITER'), async (req, res) => {
  const parsed = jobSchema.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Some fields are invalid.' });
  try {
    const job = await prisma.job.update({ where: { id: req.params.id }, data: toDbData(parsed.data) });
    res.json(fromDbJob(job));
  } catch {
    res.status(404).json({ error: 'Job not found.' });
  }
});

router.delete('/:id', requireRole('ADMIN'), async (req, res) => {
  try {
    await prisma.job.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch {
    res.status(404).json({ error: 'Job not found.' });
  }
});

export default router;
