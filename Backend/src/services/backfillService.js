import prisma from '../config/database.js';
import {
  processDocument,
  reclaimExpiredLeases,
} from './documentProcessingService.js';

function sanitize(message) {
  if (typeof message !== 'string') return '';
  return message.replace(/[A-Za-z]:\\[^\s"']+|\/[^\s"']+/g, '[path]');
}

/**
 * Find files that a backfill should consider.
 * Excludes rows that another worker is actively processing.
 */
async function findCandidates(db) {
  const now = new Date();
  return db.file.findMany({
    where: {
      extractedText: { not: null },
      chunks: { none: {} },
      NOT: {
        AND: [{ status: 'PROCESSING' }, { leaseExpiresAt: { gt: now } }],
      },
    },
    select: { id: true, fileName: true, status: true },
    orderBy: { uploadedAt: 'asc' },
  });
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.dryRun=false]
 * @param {object} [opts.db=prisma]
 * @param {Function} [opts.reclaim=reclaimExpiredLeases]
 * @param {Function} [opts.process=processDocument]
 * @param {(msg:string)=>void} [opts.log=console.log]
 * @param {(msg:string)=>void} [opts.logError=console.error]
 * @returns {Promise<{ ok:number, failed:number, candidates:number, reclaimed:number }>}
 */
export async function runBackfill(opts = {}) {
  const dryRun = opts.dryRun === true;
  const db = opts.db ?? prisma;
  const reclaim = opts.reclaim ?? reclaimExpiredLeases;
  const process = opts.process ?? processDocument;
  const log = opts.log ?? console.log;
  const logError = opts.logError ?? console.error;

  log(`Starting embedding backfill${dryRun ? ' (dry run)' : ''}...\n`);

  // ---- DRY RUN: strictly read-only. No writes anywhere. ----
  if (dryRun) {
    const candidates = await findCandidates(db);
    log(
      `Found ${candidates.length} candidate(s) that a real run would consider.\n`
    );
    for (const f of candidates) {
      log(`  would process [${f.id}] ${f.fileName} (status=${f.status})`);
    }
    log('\nDry run complete. No database writes performed.');
    return { ok: 0, failed: 0, candidates: candidates.length, reclaimed: 0 };
  }

  // ---- REAL RUN ----
  const reclaimed = await reclaim();
  if (reclaimed > 0) {
    log(`Reclaimed ${reclaimed} expired lease(s) → FAILED.\n`);
  }

  const candidates = await findCandidates(db);
  if (candidates.length === 0) {
    log('No files need backfilling. Nothing to do.');
    return { ok: 0, failed: 0, candidates: 0, reclaimed };
  }

  log(`Found ${candidates.length} file(s) needing chunks.\n`);

  let ok = 0;
  let failed = 0;

  for (const file of candidates) {
    const label = `[${file.id}] ${file.fileName}`;
    try {
      log(`→ Processing ${label}`);
      const result = await process(file.id);
      log(
        `  ✔ ${result.chunkCount} chunks${
          result.summaryGenerated ? '' : ' (summary skipped)'
        }\n`
      );
      ok++;
    } catch (err) {
      logError(`  ✘ ${label} — ${sanitize(err.message)}\n`);
      failed++;
    }
  }

  log('----------------------------------------');
  log(`Backfill complete.`);
  log(`  Success: ${ok}`);
  log(`  Failed:  ${failed}`);
  log('----------------------------------------');

  return { ok, failed, candidates: candidates.length, reclaimed };
}