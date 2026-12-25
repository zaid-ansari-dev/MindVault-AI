import { describe, it, expect, vi, beforeEach } from 'vitest';

const { runBackfill } = await import('../src/services/backfillService.js');

function makeDb(candidates) {
  return {
    file: {
      findMany: vi.fn().mockResolvedValue(candidates),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      findUnique: vi.fn(),
    },
    $transaction: vi.fn(),
    $disconnect: vi.fn(),
  };
}

function noopLog() {}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('runBackfill — dry run', () => {
  it('performs zero writes and does not reclaim leases or process files', async () => {
    const db = makeDb([
      { id: 'f1', fileName: 'a.pdf', status: 'FAILED' },
      { id: 'f2', fileName: 'b.pdf', status: 'PENDING' },
    ]);
    const reclaim = vi.fn();
    const process = vi.fn();

    const result = await runBackfill({
      dryRun: true,
      db,
      reclaim,
      process,
      log: noopLog,
      logError: noopLog,
    });

    expect(db.file.findMany).toHaveBeenCalledTimes(1);
    expect(db.file.updateMany).not.toHaveBeenCalled();
    expect(reclaim).not.toHaveBeenCalled();
    expect(process).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(result).toEqual({
      ok: 0,
      failed: 0,
      candidates: 2,
      reclaimed: 0,
    });
  });
});

describe('runBackfill — real run', () => {
  it('reclaims expired leases before scanning candidates', async () => {
    const db = makeDb([]);
    const callOrder = [];
    const reclaim = vi.fn().mockImplementation(async () => {
      callOrder.push('reclaim');
      return 2;
    });
    db.file.findMany.mockImplementation(async () => {
      callOrder.push('findMany');
      return [];
    });
    const process = vi.fn();

    const result = await runBackfill({
      dryRun: false,
      db,
      reclaim,
      process,
      log: noopLog,
      logError: noopLog,
    });

    expect(callOrder).toEqual(['reclaim', 'findMany']);
    expect(result.reclaimed).toBe(2);
  });

  it('processes each candidate exactly once in order', async () => {
    const db = makeDb([
      { id: 'f1', fileName: 'a.pdf', status: 'FAILED' },
      { id: 'f2', fileName: 'b.pdf', status: 'PENDING' },
    ]);
    const reclaim = vi.fn().mockResolvedValue(0);
    const process = vi
      .fn()
      .mockResolvedValueOnce({ chunkCount: 5, summaryGenerated: true })
      .mockResolvedValueOnce({ chunkCount: 3, summaryGenerated: true });

    const result = await runBackfill({
      dryRun: false,
      db,
      reclaim,
      process,
      log: noopLog,
      logError: noopLog,
    });

    expect(process).toHaveBeenCalledTimes(2);
    expect(process).toHaveBeenNthCalledWith(1, 'f1');
    expect(process).toHaveBeenNthCalledWith(2, 'f2');
    expect(result.ok).toBe(2);
    expect(result.failed).toBe(0);
  });

  it('continues after an individual failure and reports the count', async () => {
    const db = makeDb([
      { id: 'f1', fileName: 'a.pdf', status: 'FAILED' },
      { id: 'f2', fileName: 'b.pdf', status: 'FAILED' },
      { id: 'f3', fileName: 'c.pdf', status: 'PENDING' },
    ]);
    const reclaim = vi.fn().mockResolvedValue(0);
    const process = vi
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ chunkCount: 3, summaryGenerated: true })
      .mockResolvedValueOnce({ chunkCount: 1, summaryGenerated: true });

    const result = await runBackfill({
      dryRun: false,
      db,
      reclaim,
      process,
      log: noopLog,
      logError: noopLog,
    });

    expect(process).toHaveBeenCalledTimes(3);
    expect(result.ok).toBe(2);
    expect(result.failed).toBe(1);
  });

  it('reports candidate count and reclaimed count', async () => {
    const db = makeDb([{ id: 'f1', fileName: 'a.pdf', status: 'FAILED' }]);
    const reclaim = vi.fn().mockResolvedValue(4);
    const process = vi
      .fn()
      .mockResolvedValueOnce({ chunkCount: 2, summaryGenerated: true });

    const result = await runBackfill({
      dryRun: false,
      db,
      reclaim,
      process,
      log: noopLog,
      logError: noopLog,
    });

    expect(result).toEqual({
      ok: 1,
      failed: 0,
      candidates: 1,
      reclaimed: 4,
    });
  });
});