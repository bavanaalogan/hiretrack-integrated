// Local, dependency-free resume <-> JD matching.
// Everything here is deterministic and explainable — no external API calls.
// The final score is a weighted blend of three signals.

const STOPWORDS = new Set(
  ('a an and are as at be by for from has have in is it its of on or that the to with we you your this will their they ' +
    'our us i more most can may using used use across into over per such than then them these those role work team').split(' ')
);

function tokenize(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s]/g, ' ') // keep tech tokens like c++, c#, node.js
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

function termFreq(tokens) {
  const tf = new Map();
  for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
  return tf;
}

// Cosine similarity between two short documents using TF-IDF over just the two docs.
export function cosineSimilarity(textA, textB) {
  const a = tokenize(textA);
  const b = tokenize(textB);
  if (!a.length || !b.length) return 0;

  const tfA = termFreq(a);
  const tfB = termFreq(b);
  const vocab = new Set([...tfA.keys(), ...tfB.keys()]);

  // IDF across the 2-document corpus (mild, but down-weights words in both).
  const idf = (term) => {
    const df = (tfA.has(term) ? 1 : 0) + (tfB.has(term) ? 1 : 0);
    return Math.log((2 + 1) / (df + 1)) + 1;
  };

  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (const term of vocab) {
    const w = idf(term);
    const va = (tfA.get(term) || 0) * w;
    const vb = (tfB.get(term) || 0) * w;
    dot += va * vb;
    magA += va * va;
    magB += vb * vb;
  }
  if (!magA || !magB) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

// Which of the listed skills appear in the resume text (word-boundary, case-insensitive).
export function matchSkills(resumeText, skills) {
  const text = (resumeText || '').toLowerCase();
  const matched = [];
  const missing = [];
  for (const skill of skills) {
    const s = skill.trim().toLowerCase();
    if (!s) continue;
    // Escape for regex; allow the skill to appear as a whole token.
    const esc = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[^a-z0-9])${esc}([^a-z0-9]|$)`, 'i');
    (re.test(text) ? matched : missing).push(skill);
  }
  return { matched, missing };
}

// Best-effort "years of experience" extraction.
export function extractYears(resumeText) {
  const text = (resumeText || '').toLowerCase();
  let max = 0;
  const re = /(\d{1,2})\s*\+?\s*(?:years?|yrs?)\b/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    max = Math.max(max, parseInt(m[1], 10));
  }
  return max;
}

const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));

/**
 * Score a resume against a job. Returns a 0-100 score and an explainable breakdown.
 * Weights: required-skill coverage 55%, JD text similarity 30%, experience 15%.
 */
export function scoreResume({ resumeText, requiredSkills = [], niceToHaveSkills = [], minYearsExperience = 0, jdText = '' }) {
  const required = matchSkills(resumeText, requiredSkills);
  const nice = matchSkills(resumeText, niceToHaveSkills);

  const skillCoverage = requiredSkills.length
    ? required.matched.length / requiredSkills.length
    : 1; // no required skills defined -> don't penalise

  // Small bonus for nice-to-haves (caps the coverage at 1).
  const niceBonus = niceToHaveSkills.length ? (nice.matched.length / niceToHaveSkills.length) * 0.1 : 0;
  const coverageScore = Math.min(1, skillCoverage + niceBonus);

  const similarity = cosineSimilarity(resumeText, [jdText, requiredSkills.join(' '), niceToHaveSkills.join(' ')].join(' '));

  const years = extractYears(resumeText);
  const experienceMatch = minYearsExperience > 0 ? Math.min(1, years / minYearsExperience) : 1;

  const score = clamp((coverageScore * 0.55 + similarity * 0.3 + experienceMatch * 0.15) * 100);

  return {
    score,
    breakdown: {
      skillCoverage: clamp(coverageScore * 100),
      similarity: clamp(similarity * 100),
      experienceMatch: clamp(experienceMatch * 100),
      yearsDetected: years,
      matchedSkills: required.matched,
      missingSkills: required.missing,
      matchedNiceToHave: nice.matched,
    },
  };
}

/**
 * Score using STRUCTURED data from the parser microservice.
 *
 * This is meaningfully better than scoreResume() because:
 *   - Skills come from an explicit, de-duplicated list (the LLM pulls skills
 *     out of prose, project bullets, etc.) rather than literal text matching.
 *   - Experience is an accurately computed number of years (overlapping roles
 *     merged, internships excluded) rather than a regex guess.
 *
 * We still compute JD text similarity from the raw resume text so the blend
 * keeps its third signal. Weights match scoreResume for consistency:
 *   skill coverage 55%, JD similarity 30%, experience 15%.
 *
 * Matching parsed skills against the JD's required list is done semantically-
 * lite: case-insensitive, ignoring punctuation/spacing (so "Node.js" matches
 * "nodejs"/"node js", "scikit-learn" matches "scikit learn").
 */
const normSkill = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function scoreFromParsed({
  parsed,
  rawText = '',
  requiredSkills = [],
  niceToHaveSkills = [],
  minYearsExperience = 0,
  jdText = '',
}) {
  const candidateSkills = Array.isArray(parsed?.skills) ? parsed.skills : [];
  const normSet = new Set(candidateSkills.map(normSkill).filter(Boolean));

  const has = (skill) => {
    const n = normSkill(skill);
    if (!n) return false;
    if (normSet.has(n)) return true;
    // substring either direction catches "react" vs "reactjs", "aws" vs "awscloud"
    for (const cs of normSet) {
      if (cs.includes(n) || n.includes(cs)) return true;
    }
    return false;
  };

  const reqMatched = requiredSkills.filter(has);
  const reqMissing = requiredSkills.filter((s) => !has(s));
  const niceMatched = niceToHaveSkills.filter(has);

  const skillCoverage = requiredSkills.length ? reqMatched.length / requiredSkills.length : 1;
  const niceBonus = niceToHaveSkills.length ? (niceMatched.length / niceToHaveSkills.length) * 0.1 : 0;
  const coverageScore = Math.min(1, skillCoverage + niceBonus);

  // Prefer the accurate computed years; fall back to regex if absent.
  const years =
    typeof parsed?.total_experience_years === 'number'
      ? parsed.total_experience_years
      : extractYears(rawText);
  const experienceMatch = minYearsExperience > 0 ? Math.min(1, years / minYearsExperience) : 1;

  const similarity = cosineSimilarity(
    rawText || (candidateSkills.join(' ')),
    [jdText, requiredSkills.join(' '), niceToHaveSkills.join(' ')].join(' ')
  );

  const score = clamp((coverageScore * 0.55 + similarity * 0.3 + experienceMatch * 0.15) * 100);

  return {
    score,
    breakdown: {
      skillCoverage: clamp(coverageScore * 100),
      similarity: clamp(similarity * 100),
      experienceMatch: clamp(experienceMatch * 100),
      yearsDetected: years,
      technicalYears:
        typeof parsed?.technical_experience_years === 'number'
          ? parsed.technical_experience_years
          : null,
      matchedSkills: reqMatched,
      missingSkills: reqMissing,
      matchedNiceToHave: niceMatched,
      candidateSkillCount: candidateSkills.length,
      source: 'parser',
    },
  };
}
