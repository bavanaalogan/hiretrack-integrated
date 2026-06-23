import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { generateOffer } from '../lib/pipeline.js';

const router = Router();
router.use(requireAuth);

// Get the offer for an application (if any).
router.get('/application/:applicationId', async (req, res) => {
  const offer = await prisma.offer.findUnique({
    where: { applicationId: req.params.applicationId },
  });
  if (!offer) return res.status(404).json({ error: 'No offer for this application yet.' });
  res.json(offer);
});

// Manually (re)generate an offer — e.g. recruiter promotes someone to OFFER,
// or wants to attach a salary/start date and refresh the letter.
const genSchema = z.object({
  salary: z.string().optional(),
  startDate: z.string().optional(), // ISO date
});

router.post(
  '/application/:applicationId/generate',
  requireRole('ADMIN', 'RECRUITER', 'HIRING_MANAGER'),
  async (req, res) => {
    const parsed = genSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid offer fields.' });
    try {
      const offer = await generateOffer(req.params.applicationId, {
        actorId: req.user.id,
        salary: parsed.data.salary,
        startDate: parsed.data.startDate,
      });
      res.status(201).json(offer);
    } catch (e) {
      res.status(404).json({ error: e.message });
    }
  }
);

// Update offer status (sent / accepted / declined / rescinded). Accepting an
// offer auto-advances the application to HIRED.
const statusSchema = z.object({
  status: z.enum(['DRAFT', 'SENT', 'ACCEPTED', 'DECLINED', 'RESCINDED']),
});

router.patch('/:id/status', async (req, res) => {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid status.' });

  const offer = await prisma.offer.findUnique({ where: { id: req.params.id } });
  if (!offer) return res.status(404).json({ error: 'Offer not found.' });

  const updated = await prisma.offer.update({
    where: { id: req.params.id },
    data: { status: parsed.data.status },
  });

  // Lifecycle side effects on the application.
  if (parsed.data.status === 'ACCEPTED') {
    await prisma.application.update({
      where: { id: offer.applicationId },
      data: { stage: 'HIRED' },
    });
    await prisma.activityLog.create({
      data: {
        applicationId: offer.applicationId,
        actorId: req.user.id,
        action: 'OFFER_ACCEPTED',
        toStage: 'HIRED',
      },
    });
  } else if (parsed.data.status === 'DECLINED' || parsed.data.status === 'RESCINDED') {
    await prisma.activityLog.create({
      data: {
        applicationId: offer.applicationId,
        actorId: req.user.id,
        action: parsed.data.status === 'DECLINED' ? 'OFFER_DECLINED' : 'OFFER_RESCINDED',
      },
    });
  } else if (parsed.data.status === 'SENT') {
    await prisma.activityLog.create({
      data: { applicationId: offer.applicationId, actorId: req.user.id, action: 'OFFER_SENT' },
    });
  }

  res.json(updated);
});

// Download the offer letter as a plain-text file.
router.get('/:id/download', async (req, res) => {
  const offer = await prisma.offer.findUnique({
    where: { id: req.params.id },
    include: { application: { include: { candidate: true } } },
  });
  if (!offer) return res.status(404).json({ error: 'Offer not found.' });

  const safeName = (offer.application.candidate.name || 'candidate').replace(/[^a-z0-9]/gi, '_');
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="offer_${safeName}.txt"`);
  res.send(`Subject: ${offer.subject}\n\n${offer.body}\n`);
});

export default router;
