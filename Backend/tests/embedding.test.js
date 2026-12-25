import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  embedContent: vi.fn(),
}));

vi.mock('@google/genai', () => ({
  GoogleGenAI: vi.fn(function () {
    return { models: { embedContent: mocks.embedContent } };
  }),
}));

const DIM = 768;

function makeVector(n = DIM, value = 0.01) {
  return Array.from({ length: n }, () => value);
}

function mockResponse(vectors) {
  return { embeddings: vectors.map((v) => ({ values: v })) };
}

let embeddingService;

beforeAll(async () => {
  embeddingService = await import('../src/services/embeddingService.js');
});

beforeEach(() => {
  mocks.embedContent.mockReset();
});

describe('assertEmbeddingModelSupported', () => {
  it('accepts gemini-embedding-001', () => {
    expect(() =>
      embeddingService.assertEmbeddingModelSupported('gemini-embedding-001')
    ).not.toThrow();
  });

  it('accepts the configured default', () => {
    expect(() => embeddingService.assertEmbeddingModelSupported()).not.toThrow();
  });

  it('rejects gemini-embedding-2 with an explanatory message', () => {
    expect(() =>
      embeddingService.assertEmbeddingModelSupported('gemini-embedding-2')
    ).toThrow(/Unsupported embedding model "gemini-embedding-2"/);
    expect(() =>
      embeddingService.assertEmbeddingModelSupported('gemini-embedding-2')
    ).toThrow(/batch-input and taskType/);
  });

  it('rejects any other unsupported model', () => {
    expect(() =>
      embeddingService.assertEmbeddingModelSupported('text-embedding-004')
    ).toThrow(/Unsupported embedding model "text-embedding-004"/);
  });

  it('the exported SUPPORTED_EMBEDDING_MODEL matches the accepted value', () => {
    expect(embeddingService.SUPPORTED_EMBEDDING_MODEL).toBe('gemini-embedding-001');
  });
});

describe('toPgVectorLiteral (pgvector.toSql)', () => {
  it('serializes a numeric array', () => {
    expect(embeddingService.toPgVectorLiteral([1, 2, 3])).toBe('[1,2,3]');
  });

  it('serializes floats correctly', () => {
    expect(embeddingService.toPgVectorLiteral([0.1, -0.2, 3.5])).toBe(
      '[0.1,-0.2,3.5]'
    );
  });

  it('throws on empty array', () => {
    expect(() => embeddingService.toPgVectorLiteral([])).toThrow();
  });

  it('throws on non-array input', () => {
    expect(() => embeddingService.toPgVectorLiteral('nope')).toThrow();
    expect(() => embeddingService.toPgVectorLiteral(null)).toThrow();
  });

  it('throws on non-finite values', () => {
    expect(() => embeddingService.toPgVectorLiteral([1, NaN, 3])).toThrow(
      /non-finite/
    );
    expect(() => embeddingService.toPgVectorLiteral([1, Infinity, 3])).toThrow(
      /non-finite/
    );
  });
});

describe('generateDocumentEmbeddings — success path', () => {
  it('returns one normalized vector per input chunk', async () => {
    const chunks = ['chunk one', 'chunk two', 'chunk three'];
    mocks.embedContent.mockResolvedValueOnce(
      mockResponse(chunks.map(() => makeVector()))
    );
    const out = await embeddingService.generateDocumentEmbeddings(chunks);
    expect(out).toHaveLength(3);
    for (const v of out) {
      expect(v).toHaveLength(DIM);
      const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
      expect(norm).toBeCloseTo(1, 6);
    }
  });

  it('throws when chunkTexts is empty', async () => {
    await expect(
      embeddingService.generateDocumentEmbeddings([])
    ).rejects.toThrow();
  });

  it('throws when the SDK returns the wrong number of vectors', async () => {
    mocks.embedContent.mockResolvedValueOnce(
      mockResponse([makeVector(), makeVector()])
    );
    await expect(
      embeddingService.generateDocumentEmbeddings(['a', 'b', 'c'])
    ).rejects.toThrow(/returned 2 vectors for 3 inputs/);
  });

  it('throws when a vector has the wrong dimension', async () => {
    mocks.embedContent.mockResolvedValueOnce(mockResponse([makeVector(DIM - 1)]));
    await expect(
      embeddingService.generateDocumentEmbeddings(['a'])
    ).rejects.toThrow(/expected 768 dims/);
  });

  it('throws when a vector contains a non-finite value', async () => {
    const bad = makeVector();
    bad[10] = Number.NaN;
    mocks.embedContent.mockResolvedValueOnce(mockResponse([bad]));
    await expect(
      embeddingService.generateDocumentEmbeddings(['a'])
    ).rejects.toThrow(/non-finite/);
  });

  it('throws when a vector is all zeros (zero-norm rejection)', async () => {
    mocks.embedContent.mockResolvedValueOnce(
      mockResponse([Array.from({ length: DIM }, () => 0)])
    );
    await expect(
      embeddingService.generateDocumentEmbeddings(['a'])
    ).rejects.toThrow(/zero-norm/);
  });

  it('throws when the SDK returns a malformed response', async () => {
    mocks.embedContent.mockResolvedValueOnce({ embeddings: 'not-an-array' });
    await expect(
      embeddingService.generateDocumentEmbeddings(['a'])
    ).rejects.toThrow();
  });

  it('propagates SDK errors with context', async () => {
    mocks.embedContent.mockRejectedValueOnce(new Error('network down'));
    await expect(
      embeddingService.generateDocumentEmbeddings(['a'])
    ).rejects.toThrow(/Gemini document embedding failed: network down/);
  });
});

describe('generateQueryEmbedding', () => {
  it('returns a normalized query vector', async () => {
    mocks.embedContent.mockResolvedValueOnce(mockResponse([makeVector()]));
    const v = await embeddingService.generateQueryEmbedding('what is paging?');
    expect(v).toHaveLength(DIM);
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    expect(norm).toBeCloseTo(1, 6);
  });

  it('throws on empty query', async () => {
    await expect(embeddingService.generateQueryEmbedding('')).rejects.toThrow();
    await expect(embeddingService.generateQueryEmbedding(null)).rejects.toThrow();
  });

  it('throws when the response shape is malformed', async () => {
    mocks.embedContent.mockResolvedValueOnce({ embeddings: [] });
    await expect(
      embeddingService.generateQueryEmbedding('x')
    ).rejects.toThrow();
  });

  it('rejects a zero-norm query vector', async () => {
    mocks.embedContent.mockResolvedValueOnce(
      mockResponse([Array.from({ length: DIM }, () => 0)])
    );
    await expect(
      embeddingService.generateQueryEmbedding('x')
    ).rejects.toThrow(/zero-norm/);
  });
});