// Automated offer-letter generation.
//
// Produces a structured, copy-ready offer letter for a candidate. Like the
// rest of Hiretrack's candidate comms, nothing is actually emailed — the
// letter is stored on the Offer record and surfaced in the UI as a draft the
// recruiter can review, edit, and send through their own provider. Keeping the
// human in the loop on the final offer is deliberate.

const COMPANY = process.env.COMPANY_NAME || 'Our Company';
const SIGNOFF = process.env.OFFER_SIGNOFF || 'The Talent Team';
const DEFAULT_EXPIRY_DAYS = Number(process.env.OFFER_EXPIRY_DAYS || 7);

function fmtDate(d) {
  if (!d) return null;
  return new Date(d).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/**
 * Build an offer letter. All inputs optional except candidateName + jobTitle.
 * Returns { subject, body, expiresAt, startDate } ready to persist on Offer.
 */
export function buildOfferLetter({
  candidateName,
  jobTitle,
  department,
  location,
  salary,
  startDate,
  expiresAt,
}) {
  const name = candidateName || 'there';
  const expiry =
    expiresAt ||
    new Date(Date.now() + DEFAULT_EXPIRY_DAYS * 24 * 60 * 60 * 1000).toISOString();

  const subject = `Your offer for ${jobTitle} at ${COMPANY}`;

  const lines = [
    `Dear ${name},`,
    '',
    `We are delighted to offer you the position of ${jobTitle}${
      department ? ` in our ${department} team` : ''
    } at ${COMPANY}. The hiring team was impressed throughout the process, and we believe you'll make a real impact here.`,
    '',
    'Key details of your offer:',
    `  • Role: ${jobTitle}`,
  ];
  if (department) lines.push(`  • Department: ${department}`);
  if (location) lines.push(`  • Location: ${location}`);
  if (salary) lines.push(`  • Compensation: ${salary}`);
  if (startDate) lines.push(`  • Proposed start date: ${fmtDate(startDate)}`);
  lines.push(`  • Offer valid until: ${fmtDate(expiry)}`);
  lines.push('');
  lines.push(
    'This offer is contingent on the standard background and reference checks. A formal contract with full terms (benefits, leave, and policies) will follow separately.'
  );
  lines.push('');
  lines.push(
    `Please confirm your acceptance by replying to this message before ${fmtDate(
      expiry
    )}. If you have any questions in the meantime, we're glad to talk them through.`
  );
  lines.push('');
  lines.push('We are excited about the possibility of you joining us.');
  lines.push('');
  lines.push('Warm regards,');
  lines.push(SIGNOFF);
  lines.push(COMPANY);

  return {
    subject,
    body: lines.join('\n'),
    expiresAt: expiry,
    startDate: startDate || null,
  };
}
