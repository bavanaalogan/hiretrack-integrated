// Client for the Python resume-parser microservice.
//
// The parser service (parser-service/, FastAPI) does high-quality structured
// extraction — skills, work history, and *accurate* years of experience via
// interval-merging — using an LLM when GROQ_API_KEY is set, or a deterministic
// heuristic parser otherwise.
//
// This module is the single boundary between the Node ATS and that service.
// It is intentionally fault-tolerant: if the parser is down or slow, callers
// get `null` back and fall back to the local rule-based scorer, so an
// application is NEVER lost just because the parser hiccuped.

const PARSER_URL = process.env.PARSER_URL || 'http://localhost:8000';
const PARSER_TIMEOUT_MS = Number(process.env.PARSER_TIMEOUT_MS || 20000);

async function withTimeout(promise, ms, label) {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), ms);
  try {
    return await promise(controller.signal);
  } finally {
    clearTimeout(t);
  }
}

// Is the parser service reachable? Used for health/diagnostics endpoints.
export async function parserHealth() {
  try {
    const res = await withTimeout(
      (signal) => fetch(`${PARSER_URL}/health`, { signal }),
      4000,
      'health'
    );
    if (!res.ok) return { up: false };
    const data = await res.json();
    return { up: true, llm: !!data.llm };
  } catch {
    return { up: false };
  }
}

/**
 * Parse already-extracted resume TEXT into structured data.
 * Returns the parsed object, or null on any failure (caller should fall back).
 */
export async function parseResumeText(text) {
  if (!text || !text.trim()) return null;
  try {
    const res = await withTimeout(
      (signal) =>
        fetch(`${PARSER_URL}/parse`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
          signal,
        }),
      PARSER_TIMEOUT_MS,
      'parse'
    );
    if (!res.ok) {
      console.warn(`[parser] /parse returned ${res.status}`);
      return null;
    }
    const data = await res.json();
    if (data?.error) {
      console.warn('[parser] parse error:', data.error);
      return null;
    }
    return data;
  } catch (e) {
    console.warn('[parser] unreachable:', e.message);
    return null;
  }
}

// Normalize the parser's source tag for storage/audit.
export function parserSourceOf(parsed) {
  if (!parsed) return 'none';
  if (parsed._parser === 'heuristic-fallback') return 'heuristic-fallback';
  if (parsed._llm_error) return 'heuristic-fallback';
  return 'llm';
}
