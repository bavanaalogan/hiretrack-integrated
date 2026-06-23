import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { STAGES } from '../lib/constants.js';

const router = Router();
router.use(requireAuth);

router.get('/stats', async (_req, res) => {
  const [openJobs, totalCandidates, byStageRaw, hired] = await Promise.all([
    prisma.job.count({ where: { status: 'OPEN' } }),
    prisma.candidate.count(),
    prisma.application.groupBy({ by: ['stage'], _count: true }),
    prisma.application.count({ where: { stage: 'HIRED' } }),
  ]);

  const byStage = Object.fromEntries(STAGES.map((s) => [s, 0]));
  for (const row of byStageRaw) byStage[row.stage] = row._count;

  res.json({
    openJobs,
    totalCandidates,
    hired,
    activeApplications: byStageRaw.reduce(
      (sum, r) => sum + (r.stage === 'HIRED' || r.stage === 'REJECTED' ? 0 : r._count),
      0
    ),
    byStage,
  });
});

export default router;
