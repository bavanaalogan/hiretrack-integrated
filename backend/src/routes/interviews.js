import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { evaluateRound } from '../lib/pipeline.js';

const router = Router();
router.use(requireAuth);

router.get('/:id', async (req, res) => {
  const interview = await prisma.interview.findUnique({
    where: { id: req.params.id },
    include: {
      interviewer: { select: { id: true, name: true } },
      scorecard: true,
      application: { include: { candidate: true, job: true } },
    },
  });
  if (!interview) return res.status(404).json({ error: 'Interview not found.' });
  res.json(interview);
});

router.patch('/:id', async (req, res) => {
  const parsed = z.object({ status: z.enum(['SCHEDULED', 'COMPLETED', 'CANCELLED']) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid status.' });
  try {
    const interview = await prisma.interview.update({ where: { id: req.params.id }, data: parsed.data });
    res.json(interview);
  } catch {
    res.status(404).json({ error: 'Interview not found.' });
  }
});

// Submit feedback. Completing the round triggers the shortlist check.
const scorecardSchema = z.object({
  overallScore: z.number().int().min(0).max(100),
  recommendation: z.enum(['STRONG_YES', 'YES', 'NO', 'STRONG_NO']),
  criteria: z.array(z.object({ name: z.string(), score: z.number() })).optional(),
  comments: z.string().optional(),
});

router.post('/:id/scorecard', async (req, res) => {
  const parsed = scorecardSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Give an overall score (0-100) and a recommendation.' });

  const interview = await prisma.interview.findUnique({
    where: { id: req.params.id },
    include: { application: { include: { job: true, candidate: true } } },
  });
  if (!interview) return res.status(404).json({ error: 'Interview not found.' });

  const existing = await prisma.scorecard.findUnique({ where: { interviewId: interview.id } });
  if (existing) return res.status(409).json({ error: 'Feedback for this interview already exists.' });

  await prisma.scorecard.create({
    data: {
      interviewId: interview.id,
      applicationId: interview.applicationId,
      authorId: req.user.id,
      overallScore: parsed.data.overallScore,
      recommendation: parsed.data.recommendation,
      criteria: parsed.data.criteria ? JSON.stringify(parsed.data.criteria) : null,
      comments: parsed.data.comments,
    },
  });

  await prisma.interview.update({ where: { id: interview.id }, data: { status: 'COMPLETED' } });
  await prisma.activityLog.create({
    data: { applicationId: interview.applicationId, actorId: req.user.id, action: 'FEEDBACK_SUBMITTED' },
  });

  // Aggregate all scorecards for this application's current round.
  const round = interview.round;
  const roundScorecards = await prisma.scorecard.findMany({
    where: { applicationId: interview.applicationId, interview: { round } },
  });
  const avg = Math.round(
    roundScorecards.reduce((s, c) => s + c.overallScore, 0) / roundScorecards.length
  );

  // Are there interviews for this round still awaiting feedback?
  const pending = await prisma.interview.count({
    where: { applicationId: interview.applicationId, round, status: { not: 'COMPLETED' } },
  });

  let decision = null;
  if (pending === 0) {
    // Hand off to the automation engine: it enforces the round cap, advances,
    // auto-generates the offer at the final round, or flags/auto-rejects below
    // threshold — all logged and notified.
    decision = await evaluateRound({
      applicationId: interview.applicationId,
      round,
      average: avg,
      actorId: req.user.id,
    });
  }

  res.status(201).json({ roundAverage: avg, pendingFeedback: pending, decision });
});

export default router;
