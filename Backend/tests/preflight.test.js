import { describe, it, expect, vi } from 'vitest';
import {
  parseDbUrl,
  normalizeNeonHost,
  validateTargets,
  redactHost,
  evaluatePreflightGate,
  classifySchemaState,
  getIndexCatalogInfo,
  indexExistsLive,
  verifyIndexDefinition,
  verifyHnswIndex,
  getForeignKeyColumns,
  verifyForeignKeyColumns,
} from '../scripts/preflightDbCheck.js';

const POOLED = 'postgresql://u:p@ep-cool-fog-123-pooler.ap-southeast-1.aws.neon.tech/db1?sslmode=require';
const DIRECT = 'postgresql://u:p@ep-cool-fog-123.ap-southeast-1.aws.neon.tech/db1?sslmode=require';
const OTHER_POOLED = 'postgresql://u:p@ep-other-branch-456-pooler.ap-southeast-1.aws.neon.tech/db1?sslmode=require';
const OTHER_DB = 'postgresql://u:p@ep-cool-fog-123.ap-southeast-1.aws.neon.tech/db2?sslmode=require';

// ---------------------------------------------------------------
// parseDbUrl / normalizeNeonHost / redactHost
// ---------------------------------------------------------------

describe('parseDbUrl', () => {
  it('parses a valid postgres URL', () => {
    const t = parseDbUrl(DIRECT);
    expect(t.host).toBe('ep-cool-fog-123.ap-southeast-1.aws.neon.tech');
    expect(t.database).toBe('db1');
  });
  it('returns null for non-postgres URLs', () => {
    expect(parseDbUrl('https://example.com')).toBeNull();
    expect(parseDbUrl('')).toBeNull();
    expect(parseDbUrl(null)).toBeNull();
    expect(parseDbUrl('not a url')).toBeNull();
  });
  it('lowercases the hostname', () => {
    expect(parseDbUrl('postgresql://u:p@EP-COOL.aws.neon.tech/db').host).toBe('ep-cool.aws.neon.tech');
  });
});

describe('normalizeNeonHost', () => {
  it('strips the -pooler segment', () => {
    expect(normalizeNeonHost('ep-cool-fog-123-pooler.ap-southeast-1.aws.neon.tech'))
      .toBe('ep-cool-fog-123.ap-southeast-1.aws.neon.tech');
  });
  it('leaves direct hostnames unchanged', () => {
    expect(normalizeNeonHost('ep-cool-fog-123.ap-southeast-1.aws.neon.tech'))
      .toBe('ep-cool-fog-123.ap-southeast-1.aws.neon.tech');
  });
});

describe('redactHost', () => {
  it('masks the middle of the hostname', () => {
    expect(redactHost('ep-cool-fog-123.ap-southeast-1.aws.neon.tech'))
      .toMatch(/^ep-cool-fog-123\.\*\*\*\.neon\.tech$/);
  });
  it('handles empty input', () => {
    expect(redactHost('')).toBe('<empty>');
    expect(redactHost(undefined)).toBe('<empty>');
  });
});

// ---------------------------------------------------------------
// validateTargets
// ---------------------------------------------------------------

describe('validateTargets', () => {
  const allow = [
    'ep-cool-fog-123-pooler.ap-southeast-1.aws.neon.tech',
    'ep-cool-fog-123.ap-southeast-1.aws.neon.tech',
  ];

  it('accepts matching pooled and direct URLs for the allow-listed branch', () => {
    expect(validateTargets(POOLED, DIRECT, allow).ok).toBe(true);
  });
  it('rejects mismatched branch endpoints', () => {
    const r = validateTargets(OTHER_POOLED, DIRECT, allow);
    expect(r.ok).toBe(false);
    expect(r.errors.join(' ')).toMatch(/do not identify the same Neon branch/);
  });
  it('rejects mismatched database names', () => {
    const r = validateTargets(POOLED, OTHER_DB, allow);
    expect(r.ok).toBe(false);
    expect(r.errors.join(' ')).toMatch(/do not match/);
  });
  it('rejects a missing DIRECT_URL', () => {
    const r = validateTargets(POOLED, '', allow);
    expect(r.ok).toBe(false);
    expect(r.errors.join(' ')).toMatch(/DIRECT_URL is required/);
  });
  it('rejects an empty allow-list', () => {
    const r = validateTargets(POOLED, DIRECT, []);
    expect(r.ok).toBe(false);
    expect(r.errors.join(' ')).toMatch(/EXPECTED_TEST_DB_HOSTS is empty/);
  });
  it('rejects a hostname that is not in the allow-list', () => {
    const r = validateTargets(POOLED, DIRECT, ['some-other.example.com']);
    expect(r.ok).toBe(false);
    expect(r.errors.join(' ')).toMatch(/not in EXPECTED_TEST_DB_HOSTS/);
  });
  it('does NOT detect a production target on its own — an allow-list that includes production permits it (documented trust boundary)', () => {
    const prodPooled = 'postgresql://u:p@prod-cluster-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require';
    const prodDirect = 'postgresql://u:p@prod-cluster.us-east-1.aws.neon.tech/neondb?sslmode=require';
    const allowWithProd = [
      'prod-cluster-pooler.us-east-1.aws.neon.tech',
      'prod-cluster.us-east-1.aws.neon.tech',
    ];
    expect(validateTargets(prodPooled, prodDirect, allowWithProd).ok).toBe(true);
  });
  it('never includes credentials in any error message', () => {
    const r = validateTargets(POOLED, DIRECT, []);
    const joined = r.errors.join(' ');
    expect(joined).not.toContain('u:p');
    expect(joined).not.toContain('sslmode');
  });
});

// ---------------------------------------------------------------
// evaluatePreflightGate
// ---------------------------------------------------------------

describe('evaluatePreflightGate', () => {
  const valid = {
    NODE_ENV: 'development',
    ALLOW_DB_MIGRATION: true,
    EXPECTED_TEST_DB_HOSTS: ['ep-x.aws.neon.tech'],
  };

  it('accepts a valid non-production config', () => {
    expect(evaluatePreflightGate(valid).ok).toBe(true);
  });
  it('rejects NODE_ENV=production even when ALLOW_DB_MIGRATION=true', () => {
    const r = evaluatePreflightGate({ ...valid, NODE_ENV: 'production' });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/NODE_ENV=production/);
  });
  it('rejects ALLOW_DB_MIGRATION=false', () => {
    const r = evaluatePreflightGate({ ...valid, ALLOW_DB_MIGRATION: false });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/ALLOW_DB_MIGRATION/);
  });
  it('rejects ALLOW_DB_MIGRATION=undefined', () => {
    const { ALLOW_DB_MIGRATION, ...rest } = valid;
    expect(evaluatePreflightGate(rest).ok).toBe(false);
  });
  it('rejects an empty EXPECTED_TEST_DB_HOSTS list', () => {
    const r = evaluatePreflightGate({ ...valid, EXPECTED_TEST_DB_HOSTS: [] });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/EXPECTED_TEST_DB_HOSTS is empty/);
  });
  it('rejects a non-array EXPECTED_TEST_DB_HOSTS', () => {
    expect(evaluatePreflightGate({ ...valid, EXPECTED_TEST_DB_HOSTS: 'nope' }).ok).toBe(false);
  });
  it('production check runs first (wins over ALLOW_DB_MIGRATION=true)', () => {
    const r = evaluatePreflightGate({
      NODE_ENV: 'production',
      ALLOW_DB_MIGRATION: true,
      EXPECTED_TEST_DB_HOSTS: ['x'],
    });
    expect(r.reason).toMatch(/NODE_ENV=production/);
  });
});

// ---------------------------------------------------------------
// classifySchemaState
// ---------------------------------------------------------------

function emptyState() {
  return {
    tables: new Set(['User', 'File']),
    fileCols: {},
    enumLabels: [],
    presentProcessing: [],
  };
}

describe('classifySchemaState', () => {
  it('classifies a clean pre-migration state', () => {
    expect(classifySchemaState(emptyState()).kind).toBe('PRE_MIGRATION');
  });
  it('classifies a fully post-migration state', () => {
    const state = {
      tables: new Set(['User', 'File', 'DocumentChunk']),
      fileCols: { status: {}, processingError: {}, processingStartedAt: {}, processedAt: {}, leaseId: {}, leaseExpiresAt: {} },
      enumLabels: ['PENDING', 'PROCESSING', 'READY', 'FAILED'],
      presentProcessing: ['processingError', 'processingStartedAt', 'processedAt', 'leaseId', 'leaseExpiresAt'],
    };
    expect(classifySchemaState(state).kind).toBe('POST_MIGRATION');
  });
  it('rejects File.status present but enum absent', () => {
    const state = {
      tables: new Set(['User', 'File', 'DocumentChunk']),
      fileCols: { status: {}, processingError: {}, processingStartedAt: {}, processedAt: {}, leaseId: {}, leaseExpiresAt: {} },
      enumLabels: [],
      presentProcessing: ['processingError', 'processingStartedAt', 'processedAt', 'leaseId', 'leaseExpiresAt'],
    };
    const r = classifySchemaState(state);
    expect(r.kind).toBe('MIXED');
    expect(r.reasons.join(' ')).toMatch(/inconsistent/);
  });
  it('rejects processing columns present but File.status and enum absent', () => {
    const state = {
      tables: new Set(['User', 'File', 'DocumentChunk']),
      fileCols: { processingError: {}, processingStartedAt: {}, processedAt: {}, leaseId: {}, leaseExpiresAt: {} },
      enumLabels: [],
      presentProcessing: ['processingError', 'processingStartedAt', 'processedAt', 'leaseId', 'leaseExpiresAt'],
    };
    const r = classifySchemaState(state);
    expect(r.kind).toBe('MIXED');
    expect(r.reasons.join(' ')).toMatch(/File.status/);
  });
  it('rejects File.status present but DocumentChunk absent', () => {
    const state = {
      tables: new Set(['User', 'File']),
      fileCols: { status: {}, processingError: {}, processingStartedAt: {}, processedAt: {}, leaseId: {}, leaseExpiresAt: {} },
      enumLabels: ['PENDING', 'PROCESSING', 'READY', 'FAILED'],
      presentProcessing: ['processingError', 'processingStartedAt', 'processedAt', 'leaseId', 'leaseExpiresAt'],
    };
    const r = classifySchemaState(state);
    expect(r.kind).toBe('MIXED');
    expect(r.reasons.join(' ')).toMatch(/DocumentChunk absent/);
  });
  it('rejects DocumentChunk present but File.status absent', () => {
    const state = {
      tables: new Set(['User', 'File', 'DocumentChunk']),
      fileCols: {},
      enumLabels: [],
      presentProcessing: [],
    };
    const r = classifySchemaState(state);
    expect(r.kind).toBe('MIXED');
    expect(r.reasons.join(' ')).toMatch(/DocumentChunk present but File.status absent/);
  });
  it('rejects a partially populated processing-column set', () => {
    const state = {
      tables: new Set(['User', 'File']),
      fileCols: { processingError: {}, leaseId: {} },
      enumLabels: [],
      presentProcessing: ['processingError', 'leaseId'],
    };
    const r = classifySchemaState(state);
    expect(r.kind).toBe('MIXED');
    expect(r.reasons.join(' ')).toMatch(/partially present/);
  });
  it('rejects enum present but File.status column absent', () => {
    const state = {
      tables: new Set(['User', 'File']),
      fileCols: {},
      enumLabels: ['PENDING', 'PROCESSING', 'READY', 'FAILED'],
      presentProcessing: [],
    };
    const r = classifySchemaState(state);
    expect(r.kind).toBe('MIXED');
    expect(r.reasons.join(' ')).toMatch(/FileStatus enum exists but File.status column absent/);
  });
});

// ---------------------------------------------------------------
// Index catalog helpers
// ---------------------------------------------------------------

function baseRow(overrides = {}) {
  return {
    index_oid: 4242,
    index_name: 'X',
    index_relkind: 'i',
    is_unique: false,
    is_valid: true,
    is_ready: true,
    is_live: true,
    access_method: 'btree',
    index_schema: 'public',
    table_name: 'File',
    table_schema: 'public',
    ...overrides,
  };
}

describe('getIndexCatalogInfo', () => {
  it('returns null when no matching index is found on the expected schema+table', async () => {
    const client = { $queryRaw: vi.fn().mockResolvedValueOnce([]) };
    expect(await getIndexCatalogInfo(client, 'public', 'File', 'Nonexistent_idx')).toBeNull();
    expect(client.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('returns null when the named relation is not an index (relkind !== "i")', async () => {
    const client = { $queryRaw: vi.fn().mockResolvedValueOnce([baseRow({ index_relkind: 'r' })]) };
    expect(await getIndexCatalogInfo(client, 'public', 'File', 'File')).toBeNull();
    expect(client.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('returns null for a view (relkind "v")', async () => {
    const client = { $queryRaw: vi.fn().mockResolvedValueOnce([baseRow({ index_relkind: 'v' })]) };
    expect(await getIndexCatalogInfo(client, 'public', 'File', 'SomeView')).toBeNull();
  });

  it('returns null for a partitioned index (relkind "I")', async () => {
    const client = { $queryRaw: vi.fn().mockResolvedValueOnce([baseRow({ index_relkind: 'I' })]) };
    expect(await getIndexCatalogInfo(client, 'public', 'File', 'SomePartIdx')).toBeNull();
  });

  it('returns metadata with ordered key columns and opclasses', async () => {
    const client = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([baseRow({ index_name: 'File_userId_status_idx' })])
        .mockResolvedValueOnce([
          { column_name: 'userId', opclass: 'text_ops' },
          { column_name: 'status', opclass: 'enum_ops' },
        ]),
    };
    const info = await getIndexCatalogInfo(client, 'public', 'File', 'File_userId_status_idx');
    expect(info.table_schema).toBe('public');
    expect(info.table_name).toBe('File');
    expect(info.index_relkind).toBe('i');
    expect(info.keyColumns.map((c) => c.column_name)).toEqual(['userId', 'status']);
  });

  it('binds schema, table, and index name as parameters', async () => {
    const client = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([baseRow()])
        .mockResolvedValueOnce([{ column_name: 'id', opclass: 'text_ops' }]),
    };
    await getIndexCatalogInfo(client, 'public', 'File', 'File_pkey');
    const values = client.$queryRaw.mock.calls[0].slice(1);
    expect(values).toEqual(['File_pkey', 'public', 'File', 'public']);
  });
});

describe('indexExistsLive', () => {
  it('returns false when the index is not valid', async () => {
    const client = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([baseRow({ is_valid: false })])
        .mockResolvedValueOnce([{ column_name: 'id', opclass: 'text_ops' }]),
    };
    expect(await indexExistsLive(client, 'public', 'File', 'X')).toBe(false);
  });
  it('returns true when the index is valid, ready, and live', async () => {
    const client = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([baseRow()])
        .mockResolvedValueOnce([{ column_name: 'id', opclass: 'text_ops' }]),
    };
    expect(await indexExistsLive(client, 'public', 'File', 'X')).toBe(true);
  });
});

describe('verifyIndexDefinition', () => {
  it('rejects when the index is not found', async () => {
    const client = { $queryRaw: vi.fn().mockResolvedValueOnce([]) };
    const r = await verifyIndexDefinition(client, 'public', 'File', 'Nope', ['id']);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/not found/);
  });
  it('rejects when the index is not valid/ready/live', async () => {
    const client = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([baseRow({ is_valid: false })])
        .mockResolvedValueOnce([{ column_name: 'id', opclass: 'text_ops' }]),
    };
    const r = await verifyIndexDefinition(client, 'public', 'File', 'X', ['id'], { unique: true });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/not valid\/ready\/live/);
  });
  it('rejects when uniqueness is required but missing', async () => {
    const client = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([baseRow({ is_unique: false })])
        .mockResolvedValueOnce([{ column_name: 'id', opclass: 'text_ops' }]),
    };
    const r = await verifyIndexDefinition(client, 'public', 'File', 'X', ['id'], { unique: true });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/not UNIQUE/);
  });
  it('rejects when key columns do not match exactly in order', async () => {
    const client = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([baseRow()])
        .mockResolvedValueOnce([
          { column_name: 'status', opclass: 'enum_ops' },
          { column_name: 'userId', opclass: 'text_ops' },
        ]),
    };
    const r = await verifyIndexDefinition(client, 'public', 'File', 'X', ['userId', 'status']);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/key columns/);
  });
  it('accepts when key columns match exactly in order', async () => {
    const client = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([baseRow({ is_unique: true })])
        .mockResolvedValueOnce([
          { column_name: 'fileId', opclass: 'text_ops' },
          { column_name: 'chunkIndex', opclass: 'int4_ops' },
        ]),
    };
    const r = await verifyIndexDefinition(
      client,
      'public',
      'DocumentChunk',
      'DocumentChunk_fileId_chunkIndex_key',
      ['fileId', 'chunkIndex'],
      { unique: true }
    );
    expect(r.ok).toBe(true);
  });
});

describe('verifyHnswIndex', () => {
  function clientFor(info, cols) {
    return {
      $queryRaw: vi.fn().mockResolvedValueOnce([info]).mockResolvedValueOnce(cols),
    };
  }
  const hnswBase = {
    index_oid: 5000,
    index_name: 'DocumentChunk_embedding_hnsw_idx',
    index_relkind: 'i',
    is_unique: false,
    is_valid: true,
    is_ready: true,
    is_live: true,
    access_method: 'hnsw',
    index_schema: 'public',
    table_name: 'DocumentChunk',
    table_schema: 'public',
  };
  it('accepts a correct HNSW cosine index', async () => {
    const client = clientFor(hnswBase, [{ column_name: 'embedding', opclass: 'vector_cosine_ops' }]);
    const r = await verifyHnswIndex(client, 'public', 'DocumentChunk', 'DocumentChunk_embedding_hnsw_idx', 'embedding', 'vector_cosine_ops');
    expect(r.ok).toBe(true);
  });
  it('rejects a wrong access method', async () => {
    const client = clientFor({ ...hnswBase, access_method: 'btree' }, [{ column_name: 'embedding', opclass: 'vector_cosine_ops' }]);
    const r = await verifyHnswIndex(client, 'public', 'DocumentChunk', 'DocumentChunk_embedding_hnsw_idx', 'embedding', 'vector_cosine_ops');
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/access method/);
  });
  it('rejects a wrong opclass', async () => {
    const client = clientFor(hnswBase, [{ column_name: 'embedding', opclass: 'vector_l2_ops' }]);
    const r = await verifyHnswIndex(client, 'public', 'DocumentChunk', 'DocumentChunk_embedding_hnsw_idx', 'embedding', 'vector_cosine_ops');
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/opclass/);
  });
  it('rejects a wrong indexed column', async () => {
    const client = clientFor(hnswBase, [{ column_name: 'content', opclass: 'vector_cosine_ops' }]);
    const r = await verifyHnswIndex(client, 'public', 'DocumentChunk', 'DocumentChunk_embedding_hnsw_idx', 'embedding', 'vector_cosine_ops');
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/column/);
  });
  it('rejects an index that belongs to a different table', async () => {
    const client = clientFor({ ...hnswBase, table_name: 'OtherTable' }, [{ column_name: 'embedding', opclass: 'vector_cosine_ops' }]);
    const r = await verifyHnswIndex(client, 'public', 'DocumentChunk', 'DocumentChunk_embedding_hnsw_idx', 'embedding', 'vector_cosine_ops');
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/belongs to/);
  });
  it('rejects an index that is not live', async () => {
    const client = clientFor({ ...hnswBase, is_live: false }, [{ column_name: 'embedding', opclass: 'vector_cosine_ops' }]);
    const r = await verifyHnswIndex(client, 'public', 'DocumentChunk', 'DocumentChunk_embedding_hnsw_idx', 'embedding', 'vector_cosine_ops');
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/not valid\/ready\/live/);
  });
  it('rejects a multi-column index', async () => {
    const client = clientFor(hnswBase, [
      { column_name: 'embedding', opclass: 'vector_cosine_ops' },
      { column_name: 'fileId', opclass: 'text_ops' },
    ]);
    const r = await verifyHnswIndex(client, 'public', 'DocumentChunk', 'DocumentChunk_embedding_hnsw_idx', 'embedding', 'vector_cosine_ops');
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/key columns/);
  });
});

// ---------------------------------------------------------------
// Foreign key column mapping
// ---------------------------------------------------------------

describe('getForeignKeyColumns', () => {
  it('returns an empty array when the FK does not exist', async () => {
    const client = { $queryRaw: vi.fn().mockResolvedValueOnce([]) };
    expect(await getForeignKeyColumns(client, 'public', 'DocumentChunk', 'Missing_fkey')).toEqual([]);
  });

  it('returns ordered local/referenced columns for a single-column FK', async () => {
    const client = {
      $queryRaw: vi.fn().mockResolvedValueOnce([
        { local_column: 'fileId', referenced_column: 'id', position: 1 },
      ]),
    };
    const rows = await getForeignKeyColumns(client, 'public', 'DocumentChunk', 'DocumentChunk_fileId_fkey');
    expect(rows).toEqual([
      { localColumn: 'fileId', referencedColumn: 'id', position: 1 },
    ]);
  });

  it('returns ordered pairs for a multi-column FK', async () => {
    const client = {
      $queryRaw: vi.fn().mockResolvedValueOnce([
        { local_column: 'a', referenced_column: 'x', position: 1 },
        { local_column: 'b', referenced_column: 'y', position: 2 },
      ]),
    };
    const rows = await getForeignKeyColumns(client, 'public', 'T', 'F');
    expect(rows.map((r) => r.localColumn)).toEqual(['a', 'b']);
    expect(rows.map((r) => r.referencedColumn)).toEqual(['x', 'y']);
  });

  it('binds schema, table, and constraint name as parameters', async () => {
    const client = { $queryRaw: vi.fn().mockResolvedValueOnce([]) };
    await getForeignKeyColumns(client, 'public', 'DocumentChunk', 'DocumentChunk_fileId_fkey');
    const values = client.$queryRaw.mock.calls[0].slice(1);
    expect(values).toEqual(['DocumentChunk_fileId_fkey', 'DocumentChunk', 'public']);
  });
});

describe('verifyForeignKeyColumns', () => {
  function clientFor(rows) {
    return { $queryRaw: vi.fn().mockResolvedValueOnce(rows) };
  }

  it('accepts fileId -> id', async () => {
    const client = clientFor([{ local_column: 'fileId', referenced_column: 'id', position: 1 }]);
    const r = await verifyForeignKeyColumns(client, 'public', 'DocumentChunk', 'DocumentChunk_fileId_fkey', ['fileId'], ['id']);
    expect(r.ok).toBe(true);
  });
  it('rejects when the local column does not match', async () => {
    const client = clientFor([{ local_column: 'wrongColumn', referenced_column: 'id', position: 1 }]);
    const r = await verifyForeignKeyColumns(client, 'public', 'DocumentChunk', 'DocumentChunk_fileId_fkey', ['fileId'], ['id']);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/local columns/);
  });
  it('rejects when the referenced column does not match', async () => {
    const client = clientFor([{ local_column: 'fileId', referenced_column: 'wrongColumn', position: 1 }]);
    const r = await verifyForeignKeyColumns(client, 'public', 'DocumentChunk', 'DocumentChunk_fileId_fkey', ['fileId'], ['id']);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/referenced columns/);
  });
  it('rejects when the constraint is not found', async () => {
    const client = clientFor([]);
    const r = await verifyForeignKeyColumns(client, 'public', 'DocumentChunk', 'Missing_fkey', ['fileId'], ['id']);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/not found/);
  });
  it('accepts a multi-column FK with the expected order', async () => {
    const client = clientFor([
      { local_column: 'a', referenced_column: 'x', position: 1 },
      { local_column: 'b', referenced_column: 'y', position: 2 },
    ]);
    const r = await verifyForeignKeyColumns(client, 'public', 'T', 'F', ['a', 'b'], ['x', 'y']);
    expect(r.ok).toBe(true);
  });
  it('rejects a multi-column FK with reordered referenced columns', async () => {
    const client = clientFor([
      { local_column: 'a', referenced_column: 'y', position: 1 },
      { local_column: 'b', referenced_column: 'x', position: 2 },
    ]);
    const r = await verifyForeignKeyColumns(client, 'public', 'T', 'F', ['a', 'b'], ['x', 'y']);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/referenced columns/);
  });
});