import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

const candidateSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  phone: z.string().optional().nullable(),
  resumeUrl: z.string().optional().nullable(),
  source: z.string().optional().nullable(),
});

// List / search candidates by name or email.
router.get('/', async (req, res) => {
  const { q } = req.query;
  const candidates = await prisma.candidate.findMany({
    where: q
      ? { OR: [{ name: { contains: q } }, { email: { contains: q } }] }
      : undefined,
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { applications: true } } },
  });
  res.json(candidates);
});

router.get('/:id', async (req, res) => {
  const candidate = await prisma.candidate.findUnique({
    where: { id: req.params.id },
    include: {
      applications: {
        include: { job: { select: { id: true, title: true } } },
        orderBy: { appliedAt: 'desc' },
      },
    },
  });
  if (!candidate) return res.status(404).json({ error: 'Candidate not found.' });
  res.json(candidate);
});

router.post('/', requireRole('ADMIN', 'RECRUITER'), async (req, res) => {
  const parsed = candidateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'A candidate needs a name and valid email.' });
  const candidate = await prisma.candidate.create({ data: parsed.data });
  res.status(201).json(candidate);
});

router.patch('/:id', requireRole('ADMIN', 'RECRUITER'), async (req, res) => {
  const parsed = candidateSchema.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Some fields are invalid.' });
  try {
    const candidate = await prisma.candidate.update({ where: { id: req.params.id }, data: parsed.data });
    res.json(candidate);
  } catch {
    res.status(404).json({ error: 'Candidate not found.' });
  }
});

router.delete('/:id', requireRole('ADMIN'), async (req, res) => {
  try {
    await prisma.candidate.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch {
    res.status(404).json({ error: 'Candidate not found.' });
  }
});

export default router;
