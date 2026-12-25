import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  fileFindUnique: vi.fn(),
  fileUpdateMany: vi.fn(),
  documentChunkDeleteMany: vi.fn(),
  executeRawUnsafe: vi.fn(),
  transaction: vi.fn(),
  geminiSummary: vi.fn(),
  embedDocuments: vi.fn(),
}));

vi.mock('../src/config/database.js', () => ({
  default: {
    file: {
      findUnique: mocks.fileFindUnique,
      updateMany: mocks.fileUpdateMany,
    },
    $transaction: mocks.transaction,
  },
}));

vi.mock('../src/utils/geminiHelper.js', () => ({
  generateSummaryAndTags: mocks.geminiSummary,
  generateGroundedAnswer: vi.fn(),
}));

vi.mock('../src/services/embeddingService.js', () => ({
  generateDocumentEmbeddings: mocks.embedDocuments,
  toPgVectorLiteral: (v) => `[${v.join(',')}]`,
  assertEmbeddingModelSupported: vi.fn(),
  SUPPORTED_EMBEDDING_MODEL: 'gemini-embedding-001',
}));

const {
  processDocument,
  reclaimExpiredLeases,
  sanitizeProcessingError,
  buildBulkInsertSql,
  splitIntoBatches,
  insertChunksBatched,
  BULK_INSERT_LIMITS,
} = await import('../src/services/documentProcessingService.js');

const DIM = 768;

function fakeVector(value = 0.001) {
  return Array.from({ length: DIM }, () => value);
}

function validFile(overrides = {}) {
  return {
    id: 'f1',
    userId: 'u1',
    extractedText: 'The quick brown fox jumps over the lazy dog. '.repeat(50),
    status: 'PENDING',
    leaseId: null,
    leaseExpiresAt: null,
    ...overrides,
  };
}

function wireTransaction({ finalUpdateCount = 1 } = {}) {
  const tx = {
    documentChunk: {
      deleteMany: mocks.documentChunkDeleteMany.mockResolvedValue({}),
    },
    $executeRawUnsafe: mocks.executeRawUnsafe.mockResolvedValue(1),
    file: {
      updateMany: vi.fn().mockResolvedValue({ count: finalUpdateCount }),
    },
  };
  mocks.transaction.mockImplementationOnce(async (cb) => cb(tx));
  return tx;
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ---------------------------------------------------------------
// sanitizeProcessingError
// ---------------------------------------------------------------

describe('sanitizeProcessingError', () => {
  it('maps "no extractable text" to a safe message', () => {
    expect(sanitizeProcessingError('No extractable text in document')).toBe(
      'The document contains no extractable text.'
    );
  });

  it('maps embedding validation failures to a generic safe message', () => {
    expect(
      sanitizeProcessingError('Embedding validation failed: expected 768 dims')
    ).toBe('Embedding generation returned invalid data.');
  });

  it('maps zero-norm to the invalid-data message', () => {
    expect(sanitizeProcessingError('zero-norm vector')).toBe(
      'Embedding generation returned invalid data.'
    );
  });

  it('maps a Gemini embedding service failure to an actionable retry message', () => {
    expect(
      sanitizeProcessingError('Gemini document embedding failed: 503 /srv/keys')
    ).toBe('The AI embedding service could not be reached. Please retry.');
  });

  it('never leaks an unrecognised raw message', () => {
    const raw =
      'PrismaClientKnownRequestError: relation "File" does not exist at /var/lib/postgres';
    const out = sanitizeProcessingError(raw);
    expect(out).toBe('Processing failed. Please retry.');
    expect(out).not.toContain('Prisma');
    expect(out).not.toContain('/var/lib');
  });
});

// ---------------------------------------------------------------
// buildBulkInsertSql / splitIntoBatches / insertChunksBatched
// ---------------------------------------------------------------

describe('buildBulkInsertSql', () => {
  it('binds content as parameters, not SQL text', () => {
    const batch = [
      {
        id: 'c1',
        fileId: 'f1',
        content: "Robert'); DROP TABLE users;--",
        chunkIndex: 0,
        vectorLiteral: '[0.1,0.2]',
      },
      {
        id: 'c2',
        fileId: 'f1',
        content: 'normal',
        chunkIndex: 1,
        vectorLiteral: '[0.3,0.4]',
      },
    ];
    const { sql, params } = buildBulkInsertSql(batch);
    expect(sql).not.toContain('Robert');
    expect(sql).not.toContain('normal');
    expect(sql).toContain('$1');
    expect(params).toContain("Robert'); DROP TABLE users;--");
  });
});

describe('splitIntoBatches', () => {
  it('splits 5 rows into 3 batches with batchSize 2', () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ i }));
    expect(splitIntoBatches(rows, 2).map((b) => b.length)).toEqual([2, 2, 1]);
  });
  it('handles empty input', () => {
    expect(splitIntoBatches([], 2)).toEqual([]);
  });
  it('rejects invalid batchSize', () => {
    expect(() => splitIntoBatches([{}], 0)).toThrow();
    expect(() => splitIntoBatches([{}], -1)).toThrow();
    expect(() => splitIntoBatches([{}], 1.5)).toThrow();
  });
});

describe('insertChunksBatched', () => {
  it('with batchSize 2 and 5 rows issues exactly 3 insert calls, preserving order', async () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({
      id: `c${i}`,
      fileId: 'f1',
      content: `content-${i}`,
      chunkIndex: i,
      vectorLiteral: `[0.${i}]`,
    }));
    const tx = { $executeRawUnsafe: vi.fn().mockResolvedValue(1) };

    const calls = await insertChunksBatched(tx, rows, 2);

    expect(calls).toBe(3);
    expect(tx.$executeRawUnsafe).toHaveBeenCalledTimes(3);

    const seen = [];
    for (const [, ...params] of tx.$executeRawUnsafe.mock.calls) {
      for (let i = 0; i < params.length; i += 5) seen.push(params[i]);
    }
    expect(seen).toEqual(['c0', 'c1', 'c2', 'c3', 'c4']);
  });

  it('with 1 row issues exactly 1 insert call', async () => {
    const tx = { $executeRawUnsafe: vi.fn().mockResolvedValue(1) };
    const rows = [
      { id: 'c1', fileId: 'f1', content: 'x', chunkIndex: 0, vectorLiteral: '[1]' },
    ];
    expect(await insertChunksBatched(tx, rows, 2)).toBe(1);
    expect(tx.$executeRawUnsafe).toHaveBeenCalledTimes(1);
  });

  it('with 0 rows issues 0 insert calls', async () => {
    const tx = { $executeRawUnsafe: vi.fn() };
    expect(await insertChunksBatched(tx, [], 2)).toBe(0);
    expect(tx.$executeRawUnsafe).not.toHaveBeenCalled();
  });

  it('propagates a failure in the second batch', async () => {
    const tx = {
      $executeRawUnsafe: vi
        .fn()
        .mockResolvedValueOnce(1)
        .mockRejectedValueOnce(new Error('batch 2 failed')),
    };
    const rows = Array.from({ length: 4 }, (_, i) => ({
      id: `c${i}`,
      fileId: 'f1',
      content: 'x',
      chunkIndex: i,
      vectorLiteral: '[1]',
    }));
    await expect(insertChunksBatched(tx, rows, 2)).rejects.toThrow(/batch 2 failed/);
  });

  it('the production default respects the parameter limit', () => {
    const maxParams =
      BULK_INSERT_LIMITS.MAX_ROWS_PER_INSERT * BULK_INSERT_LIMITS.PARAMS_PER_ROW;
    expect(maxParams).toBeLessThanOrEqual(65535);
  });
});

// ---------------------------------------------------------------
// processDocument — happy path
// ---------------------------------------------------------------

describe('processDocument — happy path', () => {
  it('acquires a lease, writes chunks, marks READY, clears lease fields', async () => {
    mocks.fileFindUnique.mockResolvedValueOnce(validFile());
    mocks.fileUpdateMany.mockResolvedValueOnce({ count: 1 });
    mocks.geminiSummary.mockResolvedValueOnce({
      summary: 'A summary',
      tags: ['A', 'B', 'C'],
    });
    mocks.embedDocuments.mockImplementationOnce(async (chunks) =>
      chunks.map(() => fakeVector())
    );

    const tx = wireTransaction({ finalUpdateCount: 1 });
    const result = await processDocument('f1');

    expect(result.chunkCount).toBeGreaterThan(0);
    expect(result.summaryGenerated).toBe(true);
    expect(tx.documentChunk.deleteMany).toHaveBeenCalledWith({ where: { fileId: 'f1' } });
    const finalUpdate = tx.file.updateMany.mock.calls[0][0];
    expect(finalUpdate.where).toEqual(
      expect.objectContaining({
        id: 'f1',
        leaseId: expect.any(String),
        leaseExpiresAt: expect.objectContaining({ gt: expect.any(Date) }),
      })
    );
    expect(finalUpdate.data).toEqual(
      expect.objectContaining({
        status: 'READY',
        leaseId: null,
        leaseExpiresAt: null,
      })
    );
  });

  it('marks READY with null summary when the summary call fails', async () => {
    mocks.fileFindUnique.mockResolvedValueOnce(validFile());
    mocks.fileUpdateMany.mockResolvedValueOnce({ count: 1 });
    mocks.geminiSummary.mockRejectedValueOnce(new Error('gemini 500'));
    mocks.embedDocuments.mockImplementationOnce(async (chunks) =>
      chunks.map(() => fakeVector())
    );

    const tx = wireTransaction({ finalUpdateCount: 1 });
    const result = await processDocument('f1');

    expect(result.summaryGenerated).toBe(false);
    expect(tx.file.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'READY',
          aiSummary: null,
          topicTags: null,
        }),
      })
    );
  });

  it('passes a small batchSize override for testing', async () => {
    mocks.fileFindUnique.mockResolvedValueOnce(validFile());
    mocks.fileUpdateMany.mockResolvedValueOnce({ count: 1 });
    mocks.geminiSummary.mockResolvedValueOnce({ summary: 's', tags: ['a', 'b', 'c'] });
    mocks.embedDocuments.mockImplementationOnce(async (c) => c.map(() => fakeVector()));

    const tx = wireTransaction({ finalUpdateCount: 1 });
    await processDocument('f1', { batchSize: 2 });
    expect(tx.$executeRawUnsafe).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------
// processDocument — single failure path
// ---------------------------------------------------------------

describe('processDocument — single failure path', () => {
  it('marks FAILED exactly once when the chunk/embed stage throws', async () => {
    mocks.fileFindUnique.mockResolvedValueOnce(validFile());
    mocks.fileUpdateMany
      .mockResolvedValueOnce({ count: 1 }) // acquireLease
      .mockResolvedValueOnce({ count: 1 }); // markFailedIfHeld

    mocks.geminiSummary.mockResolvedValueOnce({ summary: 's', tags: ['a', 'b', 'c'] });
    mocks.embedDocuments.mockRejectedValueOnce(
      new Error('Gemini document embedding failed: 500 /srv/keys')
    );

    await expect(processDocument('f1')).rejects.toThrow(/Gemini document embedding failed/);

    expect(mocks.fileUpdateMany).toHaveBeenCalledTimes(2);
    const failCall = mocks.fileUpdateMany.mock.calls[1][0];
    expect(failCall.data.status).toBe('FAILED');
    expect(failCall.data.processingError).toBe(
      'The AI embedding service could not be reached. Please retry.'
    );
  });

  it('preserves the primary error when markFailedIfHeld itself throws', async () => {
    mocks.fileFindUnique.mockResolvedValueOnce(validFile());
    mocks.fileUpdateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockRejectedValueOnce(new Error('DB unreachable during cleanup'));

    mocks.geminiSummary.mockResolvedValueOnce({ summary: 's', tags: ['a', 'b', 'c'] });
    mocks.embedDocuments.mockRejectedValueOnce(new Error('embed exploded'));

    await expect(processDocument('f1')).rejects.toThrow(/embed exploded/);
  });

  it('marks FAILED once when the file has no usable text', async () => {
    mocks.fileFindUnique.mockResolvedValueOnce(validFile({ extractedText: '  ' }));
    mocks.fileUpdateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 1 });

    await expect(processDocument('f1')).rejects.toThrow(/No extractable text/);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('throws when the file does not exist', async () => {
    mocks.fileFindUnique.mockResolvedValueOnce(null);
    await expect(processDocument('f1')).rejects.toThrow(/not found/);
    expect(mocks.fileUpdateMany).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------
// processDocument — lease-loss
// ---------------------------------------------------------------

describe('processDocument — lease loss', () => {
  it('throws without running the transaction when the lease cannot be acquired', async () => {
    mocks.fileFindUnique.mockResolvedValueOnce(
      validFile({ status: 'PROCESSING', leaseId: 'other-worker-uuid' })
    );
    mocks.fileUpdateMany.mockResolvedValueOnce({ count: 0 });

    await expect(processDocument('f1')).rejects.toThrow(/could not acquire lease/);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('transaction fails when the final guarded update returns count 0', async () => {
    mocks.fileFindUnique.mockResolvedValueOnce(validFile());
    mocks.fileUpdateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    mocks.geminiSummary.mockResolvedValueOnce({ summary: 's', tags: ['a', 'b', 'c'] });
    mocks.embedDocuments.mockImplementationOnce(async (chunks) =>
      chunks.map(() => fakeVector())
    );

    wireTransaction({ finalUpdateCount: 0 });

    await expect(processDocument('f1')).rejects.toThrow(
      /Lease lost during final write/
    );
  });
});

// ---------------------------------------------------------------
// reclaimExpiredLeases
// ---------------------------------------------------------------

describe('reclaimExpiredLeases', () => {
  it('flips expired PROCESSING rows to FAILED with cleared lease fields', async () => {
    mocks.fileUpdateMany.mockResolvedValueOnce({ count: 3 });

    const count = await reclaimExpiredLeases();

    expect(count).toBe(3);
    const call = mocks.fileUpdateMany.mock.calls[0][0];
    expect(call.where.status).toBe('PROCESSING');
    expect(Array.isArray(call.where.OR)).toBe(true);
    expect(call.data).toEqual(
      expect.objectContaining({
        status: 'FAILED',
        leaseId: null,
        leaseExpiresAt: null,
        processingStartedAt: null,
      })
    );
  });

  it('returns 0 when no rows are expired', async () => {
    mocks.fileUpdateMany.mockResolvedValueOnce({ count: 0 });
    expect(await reclaimExpiredLeases()).toBe(0);
  });
});