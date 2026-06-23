// The automation engine.
//
// This is the brain that runs after each interview round's feedback is fully
// in. It enforces the configured interview-round limit and drives the
// application to an automated outcome:
//
//   round avg >= shortlistThreshold:
//       - if more rounds are allowed  -> advance, flag "ready for next round"
//       - if the round cap is reached -> auto-promote to OFFER + generate the
//                                        offer letter automatically
//   round avg <  shortlistThreshold:
//       - if job.autoRejectBelow      -> auto-reject (opt-in, off by default)
//       - otherwise                   -> flag for a human decision (default)
//
// Everything it does is written to the activity log and notified in-app, so
// every automated action is auditable. Keeping auto-reject opt-in (and a human
// always able to override the board) is a deliberate responsible-use choice:
// automated hiring decisions carry fairness and legal weight.

import { prisma } from './prisma.js';
import { notifyJobStakeholders } from './notify.js';
import { buildOfferLetter } from './offer.js';

async function log(applicationId, actorId, action, extra = {}) {
  await prisma.activityLog.create({
    data: { applicationId, actorId: actorId || null, action, ...extra },
  });
}

/**
 * Generate (or regenerate) the offer for an application and move it to OFFER.
 * Idempotent: if an offer already exists it is updated, not duplicated.
 */
export async function generateOffer(applicationId, { actorId = null, salary, startDate } = {}) {
  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    include: { candidate: true, job: true },
  });
  if (!application) throw new Error('Application not found');

  const letter = buildOfferLetter({
    candidateName: application.candidate.name,
    jobTitle: application.job.title,
    department: application.job.department,
    location: application.job.location,
    salary,
    startDate,
  });

  const data = {
    title: application.job.title,
    salary: salary || null,
    startDate: letter.startDate ? new Date(letter.startDate) : null,
    expiresAt: letter.expiresAt ? new Date(letter.expiresAt) : null,
    subject: letter.subject,
    body: letter.body,
    generatedBy: actorId || 'AUTO',
    status: 'DRAFT',
  };

  const offer = await prisma.offer.upsert({
    where: { applicationId },
    create: { applicationId, ...data },
    update: data,
  });

  // Move to OFFER stage if not already past it.
  if (application.stage !== 'OFFER' && application.stage !== 'HIRED') {
    await prisma.application.update({
      where: { id: applicationId },
      data: { stage: 'OFFER' },
    });
    await log(applicationId, actorId, 'STAGE_CHANGED', {
      fromStage: application.stage,
      toStage: 'OFFER',
    });
  }

  await log(applicationId, actorId, actorId ? 'OFFER_GENERATED' : 'OFFER_AUTO_GENERATED', {
    toStage: 'OFFER',
  });

  await notifyJobStakeholders({
    job: application.job,
    ownerId: application.ownerId,
    type: 'OFFER_READY',
    message: `Offer letter generated for ${application.candidate.name} — ${application.job.title}. Review and send.`,
    link: `/jobs/${application.jobId}`,
  });

  return offer;
}

/**
 * Run the automated decision after a round's feedback is complete.
 *
 * @param {object} args
 * @param {string} args.applicationId
 * @param {number} args.round       - the round that just completed
 * @param {number} args.average     - average overall score for the round
 * @param {string} [args.actorId]
 * @returns {object} decision summary
 */
export async function evaluateRound({ applicationId, round, average, actorId = null }) {
  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    include: { candidate: true, job: true },
  });
  if (!application) throw new Error('Application not found');

  const job = application.job;
  const passed = average >= job.shortlistThreshold;
  const maxRounds = job.maxInterviewRounds || 1;
  const atRoundCap = round >= maxRounds;

  const decision = {
    round,
    average,
    threshold: job.shortlistThreshold,
    shortlisted: passed,
    maxRounds,
    atRoundCap,
    outcome: null, // ADVANCE_NEXT_ROUND | OFFER | REJECTED | FLAGGED_FOR_REVIEW
    offer: null,
  };

  if (passed && !atRoundCap) {
    // Cleared this round, more rounds available -> advance toward next round.
    decision.outcome = 'ADVANCE_NEXT_ROUND';
    await log(applicationId, actorId, 'SHORTLISTED', { toStage: 'INTERVIEW' });
    await notifyJobStakeholders({
      job,
      ownerId: application.ownerId,
      type: 'SHORTLISTED',
      message: `${application.candidate.name} cleared round ${round}/${maxRounds} for ${job.title} (avg ${average}) — schedule round ${round + 1}.`,
      link: `/jobs/${job.id}`,
    });
  } else if (passed && atRoundCap) {
    // Cleared the final allowed round -> automated offer.
    decision.outcome = 'OFFER';
    await log(applicationId, actorId, 'ALL_ROUNDS_CLEARED');
    decision.offer = await generateOffer(applicationId, { actorId: null });
  } else if (!passed && job.autoRejectBelow) {
    // Opt-in automated rejection.
    decision.outcome = 'REJECTED';
    await prisma.application.update({
      where: { id: applicationId },
      data: { stage: 'REJECTED' },
    });
    await log(applicationId, actorId, 'AUTO_REJECTED', {
      fromStage: application.stage,
      toStage: 'REJECTED',
    });
    await notifyJobStakeholders({
      job,
      ownerId: application.ownerId,
      type: 'REJECTED',
      message: `${application.candidate.name} scored ${average} in round ${round} for ${job.title} (below ${job.shortlistThreshold}) — auto-rejected per job settings.`,
      link: `/jobs/${job.id}`,
    });
  } else {
    // Default: keep a human in the loop.
    decision.outcome = 'FLAGGED_FOR_REVIEW';
    await prisma.application.update({
      where: { id: applicationId },
      data: { flaggedForReview: true },
    });
    await log(applicationId, actorId, 'BELOW_SHORTLIST_THRESHOLD');
    await notifyJobStakeholders({
      job,
      ownerId: application.ownerId,
      type: 'SHORTLISTED',
      message: `${application.candidate.name} scored ${average}/${job.shortlistThreshold} in round ${round} for ${job.title} — below threshold, needs a decision.`,
      link: `/jobs/${job.id}`,
    });
  }

  return decision;
}
