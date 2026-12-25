import crypto from 'node:crypto';
import prisma from '../config/database.js';
import { env } from '../config/env.js';
import { chunkText } from '../utils/chunker.js';
import { generateSummaryAndTags } from '../utils/geminiHelper.js';
import {
  generateDocumentEmbeddings,
  toPgVectorLiteral,
} from './embeddingService.js';

const CLAIMABLE_STATUSES = ['PENDING', 'READY', 'FAILED'];

// Postgres parameter limit is 65,535. We use 5 params/row and keep a safe margin.
const PARAMS_PER_ROW = 5;
const MAX_ROWS_PER_INSERT = Math.floor(60000 / PARAMS_PER_ROW); // 12,000

// ---------------------------------------------------------------
// Error sanitization
// ---------------------------------------------------------------

const SAFE_ERROR_MAP = [
  { match: /no extractable text/i, message: 'The document contains no extractable text.' },
  { match: /chunker produced zero chunks/i, message: 'The document could not be split into readable sections.' },
  { match: /embedding count mismatch/i, message: 'Embedding generation returned an unexpected number of vectors.' },
  { match: /embedding validation failed/i, message: 'Embedding generation returned invalid data.' },
  { match: /zero-norm/i, message: 'Embedding generation returned invalid data.' },
  { match: /unsupported embedding model/i, message: 'Server configuration error.' },
  { match: /gemini document embedding failed/i, message: 'The AI embedding service could not be reached. Please retry.' },
  { match: /gemini summary generation failed/i, message: 'AI summary generation failed. Please retry.' },
  { match: /lease lost/i, message: 'Processing was interrupted. Please retry.' },
  { match: /transaction.*timeout|timed out/i, message: 'Processing timed out. Please retry.' },
];

export function sanitizeProcessingError(raw) {
  const msg = typeof raw === 'string' ? raw : raw?.message || 'Unknown error';
  for (const entry of SAFE_ERROR_MAP) {
    if (entry.match.test(msg)) return entry.message;
  }
  return 'Processing failed. Please retry.';
}

// ---------------------------------------------------------------
// Lease helpers
// ---------------------------------------------------------------

async function acquireLease(fileId) {
  const leaseId = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + env.PROCESSING_LEASE_MS);

  const result = await prisma.file.updateMany({
    where: {
      id: fileId,
      OR: [
        { status: { in: CLAIMABLE_STATUSES } },
        {
          status: 'PROCESSING',
          OR: [{ leaseExpiresAt: { lt: now } }, { leaseExpiresAt: null }],
        },
      ],
    },
    data: {
      status: 'PROCESSING',
      processingError: null,
      processingStartedAt: now,
      leaseId,
      leaseExpiresAt: expiresAt,
    },
  });

  return result.count === 1 ? leaseId : null;
}

async function renewLease(fileId, leaseId) {
  const now = new Date();
  const result = await prisma.file.updateMany({
    where: { id: fileId, leaseId, leaseExpiresAt: { gt: now } },
    data: { leaseExpiresAt: new Date(now.getTime() + env.PROCESSING_LEASE_MS) },
  });
  return result.count === 1;
}

async function markFailedIfHeld(fileId, leaseId, rawMessage) {
  const safe = sanitizeProcessingError(rawMessage);
  console.error(`[documentProcessing] ${fileId} failed: ${rawMessage}`);
  await prisma.file.updateMany({
    where: { id: fileId, leaseId },
    data: {
      status: 'FAILED',
      processingError: safe.slice(0, 500),
      leaseId: null,
      leaseExpiresAt: null,
      processingStartedAt: null,
    },
  });
}

export async function reclaimExpiredLeases() {
  const result = await prisma.file.updateMany({
    where: {
      status: 'PROCESSING',
      OR: [{ leaseExpiresAt: { lt: new Date() } }, { leaseExpiresAt: null }],
    },
    data: {
      status: 'FAILED',
      processingError:
        'Processing did not complete (lease expired). Retry to reprocess.',
      leaseId: null,
      leaseExpiresAt: null,
      processingStartedAt: null,
    },
  });
  return result.count;
}

// ---------------------------------------------------------------
// SQL construction and batching (exported for testing)
// ---------------------------------------------------------------

export function buildBulkInsertSql(batch) {
  const placeholders = [];
  const params = [];

  for (let i = 0; i < batch.length; i++) {
    const base = i * PARAMS_PER_ROW;
    placeholders.push(
      `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}::vector, NOW())`
    );
    params.push(
      batch[i].id,
      batch[i].fileId,
      batch[i].content,
      batch[i].chunkIndex,
      batch[i].vectorLiteral
    );
  }

  const sql =
    `INSERT INTO "DocumentChunk" ` +
    `("id","fileId","content","chunkIndex","embedding","createdAt") VALUES ` +
    placeholders.join(',');

  return { sql, params };
}

export function splitIntoBatches(rows, batchSize) {
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new Error('splitIntoBatches: batchSize must be a positive integer');
  }
  const batches = [];
  for (let i = 0; i < rows.length; i += batchSize) {
    batches.push(rows.slice(i, i + batchSize));
  }
  return batches;
}

export async function insertChunksBatched(tx, rows, batchSize = MAX_ROWS_PER_INSERT) {
  const batches = splitIntoBatches(rows, batchSize);
  for (const batch of batches) {
    const { sql, params } = buildBulkInsertSql(batch);
    await tx.$executeRawUnsafe(sql, ...params);
  }
  return batches.length;
}

export const BULK_INSERT_LIMITS = Object.freeze({ PARAMS_PER_ROW, MAX_ROWS_PER_INSERT });

// ---------------------------------------------------------------
// Main pipeline
// ---------------------------------------------------------------

export async function processDocument(fileId, options = {}) {
  const batchSize = options.batchSize ?? MAX_ROWS_PER_INSERT;

  const file = await prisma.file.findUnique({ where: { id: fileId } });
  if (!file) {
    throw new Error(`processDocument: file ${fileId} not found`);
  }

  const leaseId = await acquireLease(fileId);
  if (!leaseId) {
    throw new Error(
      'processDocument: could not acquire lease (another worker is processing this file)'
    );
  }

  let leaseLost = false;
  let heartbeatInFlight = false;

  const heartbeat = setInterval(async () => {
    if (heartbeatInFlight || leaseLost) return;
    heartbeatInFlight = true;
    try {
      const ok = await renewLease(fileId, leaseId);
      if (!ok) {
        leaseLost = true;
        console.warn(`[documentProcessing] lease lost for ${fileId}`);
      }
    } catch (err) {
      leaseLost = true;
      console.error('[documentProcessing] heartbeat error:', err.message);
    } finally {
      heartbeatInFlight = false;
    }
  }, env.PROCESSING_HEARTBEAT_MS);

  // Single failure path: the outer catch is the only place that marks FAILED.
  try {
    if (!file.extractedText || file.extractedText.trim().length < 10) {
      throw new Error('No extractable text in document');
    }

    let summary = null;
    let tags = null;
    let summaryGenerated = false;
    try {
      const ai = await generateSummaryAndTags(file.extractedText);
      summary = ai.summary;
      tags = ai.tags.join(', ');
      summaryGenerated = true;
    } catch (summaryErr) {
      console.warn(
        `[documentProcessing] summary failed for ${fileId}: ${summaryErr.message}`
      );
    }

    const chunks = chunkText(file.extractedText, {
      maxChars: env.CHUNK_MAX_CHARS,
      overlapChars: env.CHUNK_OVERLAP_CHARS,
    });
    if (chunks.length === 0) {
      throw new Error('Chunker produced zero chunks');
    }

    const embeddings = await generateDocumentEmbeddings(
      chunks.map((c) => c.content)
    );
    if (embeddings.length !== chunks.length) {
      throw new Error(
        `Embedding count mismatch: ${embeddings.length} vectors for ${chunks.length} chunks`
      );
    }

    if (leaseLost) {
      throw new Error('Lease lost before final write');
    }

    const rows = chunks.map((c, i) => ({
      id: crypto.randomUUID(),
      fileId,
      content: c.content,
      chunkIndex: c.chunkIndex,
      vectorLiteral: toPgVectorLiteral(embeddings[i]),
    }));

    await prisma.$transaction(
      async (tx) => {
        await tx.documentChunk.deleteMany({ where: { fileId } });
        await insertChunksBatched(tx, rows, batchSize);

        const now = new Date();
        const upd = await tx.file.updateMany({
          where: { id: fileId, leaseId, leaseExpiresAt: { gt: now } },
          data: {
            aiSummary: summary,
            topicTags: tags,
            status: 'READY',
            processingError: null,
            processedAt: now,
            leaseId: null,
            leaseExpiresAt: null,
            processingStartedAt: null,
          },
        });

        if (upd.count !== 1) {
          throw new Error(
            'Lease lost during final write — aborting to avoid overwriting another worker'
          );
        }
      },
      { timeout: env.DB_TX_TIMEOUT_MS, maxWait: 10_000 }
    );

    return { chunkCount: chunks.length, summaryGenerated };
  } catch (primaryErr) {
    try {
      await markFailedIfHeld(fileId, leaseId, primaryErr.message);
    } catch (cleanupErr) {
      console.error(
        '[documentProcessing] markFailedIfHeld error (primary preserved):',
        cleanupErr.message
      );
    }
    throw primaryErr;
  } finally {
    clearInterval(heartbeat);
  }
}