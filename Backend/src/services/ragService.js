import prisma from '../config/database.js';
import { env } from '../config/env.js';
import {
  generateQueryEmbedding,
  toPgVectorLiteral,
} from './embeddingService.js';
import { generateGroundedAnswer } from '../utils/geminiHelper.js';

export const NO_ANSWER_MESSAGE =
  'I cannot find this in your uploaded materials. Please upload relevant files.';

// ---------------------------------------------------------------
// Pure helpers (used by answerQuestion; exported for unit tests)
// ---------------------------------------------------------------

/**
 * Build a context string capped at maxChars, plus the exact chunks that
 * were included. Rules:
 *   - A chunk either fits entirely or is skipped. Never split a chunk.
 *   - A chunk that does not fit does NOT stop the loop; later, smaller
 *     candidates can still be considered.
 *   - Source IDs [S1]..[Sn] are assigned only to chunks actually included.
 */
export function buildContext(rows, maxChars) {
  const included = [];
  const parts = [];
  let used = 0;

  for (const row of rows) {
    const sourceId = `S${included.length + 1}`;
    const header =
      `[${sourceId}]\n` +
      `File: ${row.fileName}\n` +
      `Chunk: ${row.chunkIndex}\n` +
      `Similarity: ${row.similarity.toFixed(3)}\n` +
      `Content:\n`;

    const block = `${header}${row.content}`;
    const separator = parts.length === 0 ? 0 : 2;
    const projected = used + separator + block.length;

    if (projected > maxChars) {
      // Skip this candidate; a later, smaller one may still fit.
      continue;
    }

    parts.push(block);
    used = projected;

    included.push({
      sourceId,
      fileId: row.fileId,
      fileName: row.fileName,
      chunkIndex: row.chunkIndex,
      similarity: Number(row.similarity.toFixed(4)),
    });
  }

  return { context: parts.join('\n\n'), included };
}

export function extractCitations(answer) {
  const found = new Set();
  if (typeof answer !== 'string') return found;
  const re = /\[S(\d+)\]/g;
  let m;
  while ((m = re.exec(answer)) !== null) {
    found.add(m[1]);
  }
  return found;
}

export function sanitizeAnswer(answer, validIds) {
  if (typeof answer !== 'string') return '';
  return answer.replace(/\[S(\d+)\]/g, (match, n) =>
    validIds.has(n) ? match : ''
  );
}

// ---------------------------------------------------------------
// Main pipeline
// ---------------------------------------------------------------

export async function answerQuestion(userId, query) {
  const queryEmbedding = await generateQueryEmbedding(query);
  const vectorLiteral = toPgVectorLiteral(queryEmbedding);

  let rows;
  try {
    rows = await prisma.$queryRaw`
      SELECT
        c."id"         AS "chunkId",
        c."fileId"     AS "fileId",
        c."chunkIndex" AS "chunkIndex",
        c."content"    AS "content",
        f."fileName"   AS "fileName",
        1 - (c."embedding" <=> ${vectorLiteral}::vector) AS "similarity"
      FROM "DocumentChunk" c
      INNER JOIN "File" f ON f."id" = c."fileId"
      WHERE f."userId" = ${userId}
        AND f."status" = 'READY'
        AND c."embedding" IS NOT NULL
      ORDER BY c."embedding" <=> ${vectorLiteral}::vector
      LIMIT ${env.RAG_TOP_K}
    `;
  } catch (err) {
    throw new Error(`Vector search failed: ${err.message}`);
  }

  if (!rows || rows.length === 0) {
    return { answer: NO_ANSWER_MESSAGE, sources: [] };
  }

  const candidates = rows
    .map((r) => ({
      chunkId: r.chunkId,
      fileId: r.fileId,
      chunkIndex: r.chunkIndex,
      content: r.content,
      fileName: r.fileName,
      similarity: Number(r.similarity),
    }))
    .filter(
      (r) =>
        Number.isFinite(r.similarity) && r.similarity >= env.RAG_MIN_SIMILARITY
    );

  if (candidates.length === 0) {
    return { answer: NO_ANSWER_MESSAGE, sources: [] };
  }

  const { context, included } = buildContext(
    candidates,
    env.RAG_MAX_CONTEXT_CHARS
  );

  // If no complete chunk fits, do not call the generation model.
  if (included.length === 0) {
    return { answer: NO_ANSWER_MESSAGE, sources: [] };
  }

  const rawAnswer = await generateGroundedAnswer(context, query);

  const validNumericIds = new Set(included.map((s) => s.sourceId.slice(1)));
  const cited = extractCitations(rawAnswer);
  const validCited = [...cited].filter((n) => validNumericIds.has(n));

  // STRICT POLICY: no valid citation → no substantive answer.
  if (validCited.length === 0) {
    return { answer: NO_ANSWER_MESSAGE, sources: [] };
  }

  const cleaned = sanitizeAnswer(rawAnswer, validNumericIds);
  if (cleaned.trim().length === 0) {
    return { answer: NO_ANSWER_MESSAGE, sources: [] };
  }

  const sources = validCited
    .map((n) => included.find((s) => s.sourceId === `S${n}`))
    .filter(Boolean)
    .sort((a, b) => {
      const na = Number.parseInt(a.sourceId.slice(1), 10);
      const nb = Number.parseInt(b.sourceId.slice(1), 10);
      return na - nb;
    });

  return { answer: cleaned, sources };
}