import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  embedQuery: vi.fn(),
  generateAnswer: vi.fn(),
}));

vi.mock('../src/config/database.js', () => ({
  default: { $queryRaw: mocks.queryRaw },
}));

vi.mock('../src/services/embeddingService.js', () => ({
  generateQueryEmbedding: mocks.embedQuery,
  toPgVectorLiteral: (v) => `[${v.join(',')}]`,
  assertEmbeddingModelSupported: vi.fn(),
  SUPPORTED_EMBEDDING_MODEL: 'gemini-embedding-001',
}));

vi.mock('../src/utils/geminiHelper.js', () => ({
  generateGroundedAnswer: mocks.generateAnswer,
  generateSummaryAndTags: vi.fn(),
}));

const {
  answerQuestion,
  buildContext,
  extractCitations,
  sanitizeAnswer,
  NO_ANSWER_MESSAGE,
} = await import('../src/services/ragService.js');

beforeEach(() => {
  vi.clearAllMocks();
});

function row(overrides = {}) {
  return {
    chunkId: 'c1',
    fileId: 'f1',
    chunkIndex: 0,
    content: 'Paging divides memory into fixed-size blocks.',
    fileName: 'OS.pdf',
    similarity: 0.9,
    ...overrides,
  };
}

function embedOnce() {
  mocks.embedQuery.mockResolvedValueOnce(
    Array.from({ length: 768 }, () => 0.01)
  );
}

// ---------------------------------------------------------------
// buildContext
// ---------------------------------------------------------------

describe('buildContext', () => {
  it('assigns sequential S1..Sn and includes full chunks', () => {
    const rows = [row(), row({ chunkId: 'c2', chunkIndex: 1 })];
    const { context, included } = buildContext(rows, 10000);
    expect(included).toHaveLength(2);
    expect(included[0].sourceId).toBe('S1');
    expect(included[1].sourceId).toBe('S2');
    expect(context).toContain('[S1]');
    expect(context).toContain('[S2]');
  });

  it('skips an oversized top-ranked chunk and includes a smaller later one', () => {
    const rows = [
      row({ content: 'A'.repeat(2000), similarity: 0.95 }),
      row({
        chunkId: 'c2',
        chunkIndex: 1,
        content: 'small later chunk',
        similarity: 0.8,
      }),
    ];
    const { included } = buildContext(rows, 600);
    expect(included).toHaveLength(1);
    expect(included[0].chunkIndex).toBe(1);
    expect(included[0].sourceId).toBe('S1');
  });

  it('returns empty context when no chunk fits', () => {
    const rows = [
      row({ content: 'X'.repeat(2000) }),
      row({ chunkId: 'c2', chunkIndex: 1, content: 'Y'.repeat(2000) }),
    ];
    const { context, included } = buildContext(rows, 100);
    expect(context).toBe('');
    expect(included).toEqual([]);
  });

  it('never splits a chunk — stops cleanly when budget is exhausted', () => {
    const rows = [
      row({ content: 'x'.repeat(500) }),
      row({ chunkId: 'c2', content: 'y'.repeat(500) }),
      row({ chunkId: 'c3', content: 'z'.repeat(500) }),
    ];
    const { context, included } = buildContext(rows, 900);
    expect(included.length).toBeLessThan(3);
    expect(context.endsWith('z')).toBe(false);
  });

  it('assigns multiple sequential source IDs to multiple included chunks', () => {
    const rows = [
      row({ chunkId: 'c1', chunkIndex: 0, content: 'A'.repeat(100) }),
      row({ chunkId: 'c2', chunkIndex: 1, content: 'B'.repeat(100) }),
      row({ chunkId: 'c3', chunkIndex: 2, content: 'C'.repeat(100) }),
    ];
    const { included } = buildContext(rows, 5000);
    expect(included.map((s) => s.sourceId)).toEqual(['S1', 'S2', 'S3']);
  });
});

// ---------------------------------------------------------------
// extractCitations / sanitizeAnswer
// ---------------------------------------------------------------

describe('extractCitations', () => {
  it('collects all [S#] tokens', () => {
    const s = extractCitations('Paging [S1]. Also [S3].');
    expect(s.has('1')).toBe(true);
    expect(s.has('3')).toBe(true);
    expect(s.has('2')).toBe(false);
  });

  it('returns an empty set for non-string input', () => {
    expect(extractCitations(null).size).toBe(0);
    expect(extractCitations(undefined).size).toBe(0);
  });
});

describe('sanitizeAnswer', () => {
  it('keeps valid citations and strips invalid ones', () => {
    const out = sanitizeAnswer('Text [S1]. Also [S9].', new Set(['1']));
    expect(out).toContain('[S1]');
    expect(out).not.toContain('[S9]');
  });

  it('passes through answers without citations', () => {
    expect(sanitizeAnswer('No citations.', new Set(['1']))).toBe('No citations.');
  });
});

// ---------------------------------------------------------------
// answerQuestion — no-answer conditions
// ---------------------------------------------------------------

describe('answerQuestion — no-answer conditions', () => {
  it('returns no-answer when vector search returns zero rows', async () => {
    embedOnce();
    mocks.queryRaw.mockResolvedValueOnce([]);

    const res = await answerQuestion('u1', 'anything');
    expect(res.answer).toBe(NO_ANSWER_MESSAGE);
    expect(res.sources).toEqual([]);
  });

  it('drops rows below RAG_MIN_SIMILARITY and returns no-answer', async () => {
    embedOnce();
    mocks.queryRaw.mockResolvedValueOnce([row({ similarity: 0.01 })]);

    const res = await answerQuestion('u1', 'q');
    expect(res.answer).toBe(NO_ANSWER_MESSAGE);
    expect(res.sources).toEqual([]);
  });

  it('returns no-answer without calling the LLM when no chunk fits the budget', async () => {
    embedOnce();
    mocks.queryRaw.mockResolvedValueOnce([
      row({ content: 'X'.repeat(200000), similarity: 0.9 }),
    ]);

    const res = await answerQuestion('u1', 'q');
    expect(res.answer).toBe(NO_ANSWER_MESSAGE);
    expect(res.sources).toEqual([]);
    expect(mocks.generateAnswer).not.toHaveBeenCalled();
  });

  it('returns no-answer when the model produces no citation', async () => {
    embedOnce();
    mocks.queryRaw.mockResolvedValueOnce([row({ similarity: 0.9 })]);
    mocks.generateAnswer.mockResolvedValueOnce('An answer with no citations.');

    const res = await answerQuestion('u1', 'q');
    expect(res.answer).toBe(NO_ANSWER_MESSAGE);
    expect(res.sources).toEqual([]);
  });

  it('returns no-answer when the model cites only fabricated IDs', async () => {
    embedOnce();
    mocks.queryRaw.mockResolvedValueOnce([row({ similarity: 0.9 })]);
    mocks.generateAnswer.mockResolvedValueOnce('Answer with [S7] only.');

    const res = await answerQuestion('u1', 'q');
    expect(res.answer).toBe(NO_ANSWER_MESSAGE);
    expect(res.sources).toEqual([]);
  });
});

// ---------------------------------------------------------------
// answerQuestion — success paths
// ---------------------------------------------------------------

describe('answerQuestion — success path', () => {
  it('returns the answer and only the valid cited sources', async () => {
    embedOnce();
    mocks.queryRaw.mockResolvedValueOnce([
      row({ similarity: 0.9 }),
      row({
        chunkId: 'c2',
        chunkIndex: 1,
        content: 'Frames are fixed-size.',
        similarity: 0.85,
      }),
    ]);
    mocks.generateAnswer.mockResolvedValueOnce(
      'Paging [S1], tracked in frames [S2].'
    );

    const res = await answerQuestion('u1', 'explain paging');
    expect(res.answer).toContain('[S1]');
    expect(res.sources).toHaveLength(2);
    expect(res.sources[0].sourceId).toBe('S1');
  });

  it('strips fabricated IDs from the answer and returns only valid sources', async () => {
    embedOnce();
    mocks.queryRaw.mockResolvedValueOnce([row({ similarity: 0.9 })]);
    mocks.generateAnswer.mockResolvedValueOnce(
      'Answer referencing [S1] and fabricated [S9].'
    );

    const res = await answerQuestion('u1', 'q');
    expect(res.answer).toContain('[S1]');
    expect(res.answer).not.toContain('[S9]');
    expect(res.sources).toHaveLength(1);
    expect(res.sources[0].sourceId).toBe('S1');
  });
});

// ---------------------------------------------------------------
// answerQuestion — error propagation
// ---------------------------------------------------------------

describe('answerQuestion — error propagation', () => {
  it('propagates embedding failure', async () => {
    mocks.embedQuery.mockRejectedValueOnce(new Error('boom'));
    await expect(answerQuestion('u1', 'q')).rejects.toThrow(/boom/);
  });

  it('wraps vector-search failure with a clear message', async () => {
    embedOnce();
    mocks.queryRaw.mockRejectedValueOnce(new Error('db down'));
    await expect(answerQuestion('u1', 'q')).rejects.toThrow(/Vector search failed/);
  });
});