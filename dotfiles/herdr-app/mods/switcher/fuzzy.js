// fzf-style fuzzy scoring, behind rows.js. Pure.
//
//   score(query, fields) -> number | null   null: no match
//
// The query's characters must appear in a field in order, case-insensitively.
// A match scores more when its characters start words (after a space, `-`,
// `_`, `/`, `.` or at the start), follow a camelCase hump, or run together,
// and less for each gap between them: the weights of fzf's v2 algorithm.
// The best alignment wins, found by dynamic programming.

const MATCH = 16;
const GAP_START = -3;
const GAP_EXTENSION = -1;
const BONUS_START = 10; // at the very start, or after a space
const BONUS_BOUNDARY = 8; // after a separator
const BONUS_CAMEL = 7;
const BONUS_CONSECUTIVE = -(GAP_START + GAP_EXTENSION);
const FIRST_CHAR_MULTIPLIER = 2;

export function score(query, fields) {
  const q = query.toLowerCase();
  let best = null;
  for (const field of fields) {
    if (!field) continue;
    const s = fieldScore(q, field);
    if (s !== null && (best === null || s > best)) best = s;
  }
  return best;
}

function fieldScore(q, text) {
  const t = text.toLowerCase();
  const n = q.length;
  const m = t.length;
  if (!n) return 0;
  // matched[j]: best score with q[0..i] matched, q[i] at t[j].
  // gapped[j]: best score with q[0..i] matched somewhere before j.
  let prevMatched = new Array(m).fill(null);
  let prevGapped = new Array(m).fill(null);
  for (let i = 0; i < n; i++) {
    const matched = new Array(m).fill(null);
    const gapped = new Array(m).fill(null);
    for (let j = 0; j < m; j++) {
      if (t[j] === q[i]) {
        const b = bonus(text, j);
        if (i === 0) matched[j] = MATCH + b * FIRST_CHAR_MULTIPLIER;
        else if (j > 0) {
          const run = prevMatched[j - 1];
          const gap = prevGapped[j - 1];
          const viaRun = run === null ? null : run + MATCH + Math.max(b, BONUS_CONSECUTIVE);
          const viaGap = gap === null ? null : gap + MATCH + b;
          matched[j] = max(viaRun, viaGap);
        }
      }
      if (j > 0) {
        const opened = matched[j - 1] === null ? null : matched[j - 1] + GAP_START;
        const extended = gapped[j - 1] === null ? null : gapped[j - 1] + GAP_EXTENSION;
        gapped[j] = max(opened, extended);
      }
    }
    prevMatched = matched;
    prevGapped = gapped;
  }
  return prevMatched.reduce(max, null);
}

function bonus(text, j) {
  if (j === 0) return BONUS_START;
  const prev = text[j - 1];
  const ch = text[j];
  if (!isWord(ch)) return 0;
  if (prev === " ") return BONUS_START;
  if (!isWord(prev)) return BONUS_BOUNDARY;
  if (isLower(prev) && isUpper(ch)) return BONUS_CAMEL;
  return 0;
}

const isWord = (ch) => /[\p{L}\p{N}]/u.test(ch);
const isLower = (ch) => ch !== ch.toUpperCase();
const isUpper = (ch) => ch !== ch.toLowerCase();
const max = (a, b) => (a === null ? b : b === null ? a : Math.max(a, b));
