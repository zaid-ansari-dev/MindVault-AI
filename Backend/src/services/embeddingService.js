import { GoogleGenAI } from '@google/genai';
import pgvector from 'pgvector';
import { env } from '../config/env.js';

export const SUPPORTED_EMBEDDING_MODEL = 'gemini-embedding-001';

let _client = null;

function getClient() {
  if (!_client) {
    _client = new GoogleGenAI({
      apiKey: env.GEMINI_API_KEY,
      httpOptions: {
        timeout: 20000,
        retryOptions: {
          attempts: 2,
          initialDelay: 1,
          maxDelay: 2,
          expBase: 2,
          jitter: 1,
          httpStatusCodes: [408, 429, 500, 502, 503, 504],
        },
      },
    });
  }

  return _client;
}

/**
 * Rejects unsupported embedding models with an actionable message.
 * Accepts an optional argument so tests can call it directly.
 */
export function assertEmbeddingModelSupported(model = env.GEMINI_EMBEDDING_MODEL) {
  if (model !== SUPPORTED_EMBEDDING_MODEL) {
    throw new Error(
      `Unsupported embedding model "${model}". Only "${SUPPORTED_EMBEDDING_MODEL}" ` +
        `is supported by this V0.1 implementation because its batch-input and ` +
        `taskType semantics match the pipeline.`
    );
  }
}

const BATCH_SIZE = 50;

function validate(values, ctx) {
  if (!Array.isArray(values)) {
    throw new Error(`Embedding validation failed (${ctx}): not an array`);
  }
  if (values.length !== env.GEMINI_EMBEDDING_DIMENSIONS) {
    throw new Error(
      `Embedding validation failed (${ctx}): expected ${env.GEMINI_EMBEDDING_DIMENSIONS} dims, got ${values.length}`
    );
  }
  for (const v of values) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new Error(
        `Embedding validation failed (${ctx}): contains non-finite value`
      );
    }
  }
}

function validateAndNormalize(values, ctx) {
  validate(values, ctx);

  let sumSq = 0;
  for (const v of values) sumSq += v * v;
  const norm = Math.sqrt(sumSq);

  if (norm === 0) {
    throw new Error(
      `Embedding validation failed (${ctx}): zero-norm vector cannot be used for retrieval`
    );
  }

  // gemini-embedding-001 only auto-normalizes the full 3072d output.
  // Truncated dims (768, 1536) require manual L2 normalization.
  if (env.GEMINI_EMBEDDING_DIMENSIONS !== 3072) {
    return values.map((v) => v / norm);
  }
  return values;
}

export async function generateDocumentEmbeddings(chunkTexts) {
  assertEmbeddingModelSupported();

  if (!Array.isArray(chunkTexts) || chunkTexts.length === 0) {
    throw new Error('generateDocumentEmbeddings: no chunk texts provided');
  }

  const results = [];

  for (let i = 0; i < chunkTexts.length; i += BATCH_SIZE) {
    const batch = chunkTexts.slice(i, i + BATCH_SIZE);

    let response;
    try {
      response = await getClient().models.embedContent({
        model: SUPPORTED_EMBEDDING_MODEL,
        contents: batch,
        config: {
          taskType: 'RETRIEVAL_DOCUMENT',
          outputDimensionality: env.GEMINI_EMBEDDING_DIMENSIONS,
        },
      });
    } catch (err) {
      throw new Error(`Gemini document embedding failed: ${err.message}`);
    }

    if (!response || !Array.isArray(response.embeddings)) {
      throw new Error('Gemini document embedding returned malformed response');
    }
    if (response.embeddings.length !== batch.length) {
      throw new Error(
        `Gemini document embedding returned ${response.embeddings.length} vectors for ${batch.length} inputs`
      );
    }

    for (let j = 0; j < response.embeddings.length; j++) {
      const raw = response.embeddings[j].values;
      results.push(validateAndNormalize(raw, `doc batch ${i} idx ${j}`));
    }
  }

  return results;
}

export async function generateQueryEmbedding(query) {
  assertEmbeddingModelSupported();

  if (!query || typeof query !== 'string' || query.trim().length === 0) {
    throw new Error('generateQueryEmbedding: query is empty');
  }

  let response;
  try {
    response = await getClient().models.embedContent({
      model: SUPPORTED_EMBEDDING_MODEL,
      contents: [query.trim()],
      config: {
        taskType: 'RETRIEVAL_QUERY',
        outputDimensionality: env.GEMINI_EMBEDDING_DIMENSIONS,
      },
    });
  } catch (err) {
    throw new Error(`Gemini query embedding failed: ${err.message}`);
  }

  if (
    !response ||
    !Array.isArray(response.embeddings) ||
    response.embeddings.length === 0
  ) {
    throw new Error('Gemini query embedding returned malformed response');
  }

  const raw = response.embeddings[0].values;
  return validateAndNormalize(raw, 'query');
}

/**
 * Serialize a numeric vector using pgvector's toSql(). Values are validated
 * before serialization so pgvector never sees a bad input.
 */
export function toPgVectorLiteral(values) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error('toPgVectorLiteral: expected a non-empty array');
  }
  for (const v of values) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new Error('toPgVectorLiteral: contains non-finite value');
    }
  }
  return pgvector.toSql(values);
}