export const CHUNK_DEFAULTS = Object.freeze({
  maxChars: 2000,
  overlapChars: 200,
});

const OVERLAP_SEPARATOR = '\n\n';
const SEP_LEN = OVERLAP_SEPARATOR.length; // 2

function normalize(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitOversized(paragraph, limit) {
  const parts = [];
  const sentences = paragraph.split(/(?<=[.!?])\s+/);
  let buf = '';

  for (const s of sentences) {
    if (s.length > limit) {
      if (buf) {
        parts.push(buf);
        buf = '';
      }
      for (let i = 0; i < s.length; i += limit) {
        parts.push(s.slice(i, i + limit));
      }
      continue;
    }
    const candidate = buf ? `${buf} ${s}` : s;
    if (candidate.length <= limit) {
      buf = candidate;
    } else {
      if (buf) parts.push(buf);
      buf = s;
    }
  }
  if (buf) parts.push(buf);
  return parts;
}

/**
 * @param {string} input
 * @param {{ maxChars?: number, overlapChars?: number }} [opts]
 * @returns {{ content: string, chunkIndex: number }[]}
 *
 * GUARANTEE: for every returned chunk, content.length <= maxChars.
 * `maxChars` includes the overlap prefix.
 */
export function chunkText(input, opts = {}) {
  const maxChars = opts.maxChars ?? CHUNK_DEFAULTS.maxChars;
  const overlapChars = opts.overlapChars ?? CHUNK_DEFAULTS.overlapChars;

  if (!Number.isInteger(maxChars) || maxChars < 100) {
    throw new Error('chunkText: maxChars must be an integer >= 100');
  }
  if (!Number.isInteger(overlapChars) || overlapChars < 0) {
    throw new Error('chunkText: overlapChars must be a non-negative integer');
  }
  if (overlapChars > Math.floor(maxChars / 2)) {
    throw new Error('chunkText: overlapChars must be <= maxChars / 2');
  }
  if (typeof input !== 'string') return [];

  const text = normalize(input);
  if (text.length === 0) return [];

  // Body budget: the size a chunk's own content may reach before any
  // overlap prefix is prepended.
  const bodyBudget =
    overlapChars > 0 ? maxChars - overlapChars - SEP_LEN : maxChars;

  const paragraphs = text.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  const atoms = [];
  for (const p of paragraphs) {
    if (p.length <= bodyBudget) {
      atoms.push(p);
    } else {
      atoms.push(...splitOversized(p, bodyBudget));
    }
  }

  const bodies = [];
  let buf = '';
  for (const atom of atoms) {
    const candidate = buf ? `${buf}${OVERLAP_SEPARATOR}${atom}` : atom;
    if (candidate.length <= bodyBudget) {
      buf = candidate;
    } else {
      if (buf) bodies.push(buf);
      buf = atom;
    }
  }
  if (buf) bodies.push(buf);

  if (bodies.length === 0) return [];

  const out = [];
  for (let i = 0; i < bodies.length; i++) {
    let content = bodies[i];
    if (i > 0 && overlapChars > 0) {
      const prev = bodies[i - 1];
      const start = Math.max(0, prev.length - overlapChars);
      const slice = prev.slice(start);
      content = `${slice}${OVERLAP_SEPARATOR}${content}`;
    }
    out.push({ content, chunkIndex: i });
  }

  for (const c of out) {
    if (c.content.length > maxChars) {
      throw new Error(
        `chunkText: internal invariant violated — chunk ${c.chunkIndex} is ${c.content.length} > ${maxChars}`
      );
    }
  }

  return out;
}