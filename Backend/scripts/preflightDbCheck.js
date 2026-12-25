

// Fail-closed preflight for the migration workflow.
// All schema queries run through a dedicated Prisma client configured with
// DIRECT_URL — the same connection Prisma Migrate uses.

import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';
import '../src/config/env.js';
import { env } from '../src/config/env.js';
import { PrismaClient } from '@prisma/client';

// ===============================================================
// Pure helpers (exported for tests)
// ===============================================================

export function parseDbUrl(raw) {
  if (typeof raw !== 'string' || raw.trim().length === 0) return null;
  try {
    const u = new URL(raw);
    if (!/^postgres(ql)?:$/.test(u.protocol)) return null;
    return {
      host: u.hostname.toLowerCase(),
      database: u.pathname.replace(/^\//, ''),
      user: decodeURIComponent(u.username || ''),
    };
  } catch {
    return null;
  }
}

export function normalizeNeonHost(host) {
  if (typeof host !== 'string') return '';
  return host.toLowerCase().replace(/-pooler(?=\.)/, '');
}

export function redactHost(host) {
  if (typeof host !== 'string' || host.length === 0) return '<empty>';
  const parts = host.split('.');
  if (parts.length < 3) return host;
  return `${parts[0]}.***.${parts.slice(-2).join('.')}`;
}

export function validateTargets(dbUrlRaw, directUrlRaw, allowList) {
  const errors = [];

  if (typeof dbUrlRaw !== 'string' || dbUrlRaw.trim().length === 0) {
    errors.push('DATABASE_URL is required.');
  }
  if (typeof directUrlRaw !== 'string' || directUrlRaw.trim().length === 0) {
    errors.push('DIRECT_URL is required for migration.');
  }
  if (!Array.isArray(allowList) || allowList.length === 0) {
    errors.push('EXPECTED_TEST_DB_HOSTS is empty. Refusing to proceed.');
    return { ok: false, errors, dbTarget: null, directTarget: null };
  }
  if (errors.length > 0) {
    return { ok: false, errors, dbTarget: null, directTarget: null };
  }

  const dbTarget = parseDbUrl(dbUrlRaw);
  if (!dbTarget) errors.push('DATABASE_URL could not be parsed as a PostgreSQL URL.');
  const directTarget = parseDbUrl(directUrlRaw);
  if (!directTarget) errors.push('DIRECT_URL could not be parsed as a PostgreSQL URL.');
  if (!dbTarget || !directTarget) {
    return { ok: false, errors, dbTarget, directTarget };
  }

  const dbNorm = normalizeNeonHost(dbTarget.host);
  const directNorm = normalizeNeonHost(directTarget.host);

  if (dbNorm !== directNorm) {
    errors.push(
      `DATABASE_URL and DIRECT_URL do not identify the same Neon branch. ` +
        `Normalized: "${dbNorm}" vs "${directNorm}".`
    );
  }
  if (dbTarget.database !== directTarget.database) {
    errors.push(
      `DATABASE_URL database "${dbTarget.database}" and DIRECT_URL database ` +
        `"${directTarget.database}" do not match.`
    );
  }

  const normAllow = allowList.map((h) => normalizeNeonHost(h));
  if (!normAllow.includes(directNorm)) {
    errors.push(`DIRECT_URL target (normalized "${directNorm}") is not in EXPECTED_TEST_DB_HOSTS.`);
  }
  if (!normAllow.includes(dbNorm)) {
    errors.push(`DATABASE_URL target (normalized "${dbNorm}") is not in EXPECTED_TEST_DB_HOSTS.`);
  }

  return { ok: errors.length === 0, errors, dbTarget, directTarget };
}

export function evaluatePreflightGate(cfg) {
  if (cfg.NODE_ENV === 'production') {
    return {
      ok: false,
      reason: 'NODE_ENV=production. Preflight refuses to run against production.',
    };
  }
  if (cfg.ALLOW_DB_MIGRATION !== true) {
    return { ok: false, reason: 'ALLOW_DB_MIGRATION is not true.' };
  }
  if (!Array.isArray(cfg.EXPECTED_TEST_DB_HOSTS) || cfg.EXPECTED_TEST_DB_HOSTS.length === 0) {
    return { ok: false, reason: 'EXPECTED_TEST_DB_HOSTS is empty.' };
  }
  return { ok: true };
}

export function classifySchemaState(state) {
  const hasFileStatusCol = !!state.fileCols.status;
  const hasFileStatusEnum = state.enumLabels.length > 0;
  const hasAnyProcessing = state.presentProcessing.length > 0;
  const hasAllProcessing = state.presentProcessing.length === 5;
  const hasChunkTable = state.tables.has('DocumentChunk');

  const flags = { hasFileStatusCol, hasFileStatusEnum, hasAnyProcessing, hasAllProcessing, hasChunkTable };

  if (!hasFileStatusCol && !hasFileStatusEnum && !hasAnyProcessing && !hasChunkTable) {
    return { kind: 'PRE_MIGRATION', flags };
  }
  if (hasFileStatusCol && hasFileStatusEnum && hasAllProcessing && hasChunkTable) {
    return { kind: 'POST_MIGRATION', flags };
  }

  const reasons = [];
  if (hasFileStatusCol !== hasFileStatusEnum) {
    reasons.push('File.status column and FileStatus enum are inconsistent');
  }
  if (hasAnyProcessing && !hasAllProcessing) {
    reasons.push(`processing columns partially present: [${state.presentProcessing.join(', ')}]`);
  }
  if (hasAllProcessing && !hasFileStatusCol) {
    reasons.push('processing columns present but File.status column absent');
  }
  if (hasFileStatusCol && !hasChunkTable) {
    reasons.push('File.status present but DocumentChunk absent');
  }
  if (hasChunkTable && !hasFileStatusCol) {
    reasons.push('DocumentChunk present but File.status absent');
  }
  if (hasFileStatusEnum && !hasFileStatusCol) {
    reasons.push('FileStatus enum exists but File.status column absent');
  }
  if (reasons.length === 0) reasons.push('schema state is inconsistent');
  return { kind: 'MIXED', flags, reasons };
}

// ===============================================================
// Dedicated client for the migration target
// ===============================================================

function makeMigrationClient() {
  return new PrismaClient({
    datasources: { db: { url: env.DIRECT_URL } },
    log: ['error'],
  });
}

// ===============================================================
// Catalog helpers — schema- and table-scoped
// ===============================================================

async function tableExists(client, tableName) {
  const rows = await client.$queryRaw`
    SELECT 1 AS present FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = ${tableName}
    LIMIT 1
  `;
  return rows.length > 0;
}

export async function getIndexCatalogInfo(client, schemaName, tableName, indexName) {
  const base = await client.$queryRaw`
    SELECT
      c.oid::int         AS index_oid,
      c.relname          AS index_name,
      c.relkind          AS index_relkind,
      i.indisunique      AS is_unique,
      i.indisvalid       AS is_valid,
      i.indisready       AS is_ready,
      i.indislive        AS is_live,
      am.amname          AS access_method,
      n.nspname          AS index_schema,
      t.relname          AS table_name,
      tn.nspname         AS table_schema
    FROM pg_class c
    JOIN pg_namespace n   ON n.oid = c.relnamespace
    JOIN pg_index i       ON i.indexrelid = c.oid
    JOIN pg_class t       ON t.oid = i.indrelid
    JOIN pg_namespace tn  ON tn.oid = t.relnamespace
    JOIN pg_am am         ON am.oid = c.relam
    WHERE c.relname = ${indexName}
      AND n.nspname  = ${schemaName}
      AND t.relname  = ${tableName}
      AND tn.nspname = ${schemaName}
    LIMIT 1
  `;
  if (base.length === 0) return null;
  const info = base[0];
  if (info.index_relkind !== 'i') return null;

  const cols = await client.$queryRaw`
    SELECT a.attname AS column_name, opc.opcname AS opclass
    FROM pg_index i
    CROSS JOIN LATERAL generate_series(0, i.indnkeyatts - 1) AS pos(v)
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[v]
    JOIN pg_opclass opc ON opc.oid = i.indclass[v]
    WHERE i.indexrelid = (
      SELECT c.oid FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_index i2 ON i2.indexrelid = c.oid
      JOIN pg_class t ON t.oid = i2.indrelid
      JOIN pg_namespace tn ON tn.oid = t.relnamespace
      WHERE c.relname = ${indexName}
        AND n.nspname = ${schemaName}
        AND t.relname = ${tableName}
        AND tn.nspname = ${schemaName}
    )
    ORDER BY v
  `;

  return { ...info, keyColumns: cols };
}

export async function indexExistsLive(client, schemaName, tableName, indexName) {
  const info = await getIndexCatalogInfo(client, schemaName, tableName, indexName);
  if (!info) return false;
  return info.is_valid === true && info.is_ready === true && info.is_live === true;
}

export async function verifyIndexDefinition(
  client,
  schemaName,
  tableName,
  indexName,
  expectedColumns,
  opts = {}
) {
  const info = await getIndexCatalogInfo(client, schemaName, tableName, indexName);
  if (!info) {
    return {
      ok: false,
      reason: `Index "${schemaName}"."${tableName}"."${indexName}" not found.`,
    };
  }
  if (!(info.is_valid && info.is_ready && info.is_live)) {
    return {
      ok: false,
      reason:
        `Index "${indexName}" is not valid/ready/live ` +
        `(valid=${info.is_valid}, ready=${info.is_ready}, live=${info.is_live}).`,
    };
  }
  if (opts.unique === true && !info.is_unique) {
    return { ok: false, reason: `Index "${indexName}" is not UNIQUE.` };
  }
  if (opts.unique === false && info.is_unique) {
    return { ok: false, reason: `Index "${indexName}" is UNIQUE but was expected non-unique.` };
  }

  const cols = info.keyColumns.map((c) => c.column_name);
  const expected = [...expectedColumns];
  const matches =
    cols.length === expected.length && cols.every((c, i) => c === expected[i]);
  if (!matches) {
    return {
      ok: false,
      reason: `Index "${indexName}" key columns [${cols.join(', ')}], expected [${expected.join(', ')}].`,
    };
  }
  return { ok: true, info };
}

export async function verifyHnswIndex(
  client,
  schemaName,
  tableName,
  indexName,
  expectedColumn,
  expectedOpclass
) {
  const info = await getIndexCatalogInfo(client, schemaName, tableName, indexName);
  if (!info) {
    return {
      ok: false,
      reason: `Index "${indexName}" not found on "${schemaName}"."${tableName}".`,
    };
  }
  if (info.table_schema !== schemaName || info.table_name !== tableName) {
    return {
      ok: false,
      reason:
        `Index "${indexName}" belongs to ` +
        `"${info.table_schema}"."${info.table_name}", expected ` +
        `"${schemaName}"."${tableName}".`,
    };
  }
  if (!(info.is_valid && info.is_ready && info.is_live)) {
    return {
      ok: false,
      reason:
        `Index "${indexName}" is not valid/ready/live ` +
        `(valid=${info.is_valid}, ready=${info.is_ready}, live=${info.is_live}).`,
    };
  }
  if (info.access_method !== 'hnsw') {
    return {
      ok: false,
      reason: `Index "${indexName}" access method "${info.access_method}", expected "hnsw".`,
    };
  }
  if (info.keyColumns.length !== 1) {
    return {
      ok: false,
      reason: `Index "${indexName}" has ${info.keyColumns.length} key columns, expected 1.`,
    };
  }
  const kc = info.keyColumns[0];
  if (kc.column_name !== expectedColumn) {
    return {
      ok: false,
      reason: `Index "${indexName}" indexes column "${kc.column_name}", expected "${expectedColumn}".`,
    };
  }
  if (kc.opclass !== expectedOpclass) {
    return {
      ok: false,
      reason: `Index "${indexName}" uses opclass "${kc.opclass}", expected "${expectedOpclass}".`,
    };
  }
  return { ok: true, info };
}

export async function getForeignKeyColumns(client, schemaName, tableName, constraintName) {
  const rows = await client.$queryRaw`
    SELECT
      a.attname          AS local_column,
      b.attname          AS referenced_column,
      lk.ordinality::int AS position
    FROM pg_constraint c
    JOIN pg_class t       ON t.oid = c.conrelid
    JOIN pg_namespace tn  ON tn.oid = t.relnamespace
    CROSS JOIN LATERAL unnest(c.conkey, c.confkey)
      WITH ORDINALITY AS lk(local_attnum, ref_attnum, ordinality)
    JOIN pg_attribute a
      ON a.attrelid = c.conrelid
     AND a.attnum   = lk.local_attnum
     AND NOT a.attisdropped
    JOIN pg_attribute b
      ON b.attrelid = c.confrelid
     AND b.attnum   = lk.ref_attnum
     AND NOT b.attisdropped
    WHERE c.contype  = 'f'
      AND c.conname  = ${constraintName}
      AND t.relname  = ${tableName}
      AND tn.nspname = ${schemaName}
    ORDER BY lk.ordinality
  `;
  return rows.map((r) => ({
    localColumn: r.local_column,
    referencedColumn: r.referenced_column,
    position: r.position,
  }));
}

export async function verifyForeignKeyColumns(
  client,
  schemaName,
  tableName,
  constraintName,
  expectedLocal,
  expectedReferenced
) {
  const rows = await getForeignKeyColumns(client, schemaName, tableName, constraintName);
  if (rows.length === 0) {
    return {
      ok: false,
      reason: `FK "${constraintName}" on "${schemaName}"."${tableName}" not found.`,
    };
  }
  const locals = rows.map((r) => r.localColumn);
  const refs = rows.map((r) => r.referencedColumn);
  const wantLocal = [...expectedLocal];
  const wantRef = [...expectedReferenced];

  const matchLocal =
    locals.length === wantLocal.length && locals.every((c, i) => c === wantLocal[i]);
  if (!matchLocal) {
    return {
      ok: false,
      reason: `FK "${constraintName}" local columns [${locals.join(', ')}], expected [${wantLocal.join(', ')}].`,
    };
  }

  const matchRef =
    refs.length === wantRef.length && refs.every((c, i) => c === wantRef[i]);
  if (!matchRef) {
    return {
      ok: false,
      reason: `FK "${constraintName}" referenced columns [${refs.join(', ')}], expected [${wantRef.join(', ')}].`,
    };
  }
  return { ok: true, rows };
}

// ===============================================================
// Individual preflight checks
// ===============================================================

async function checkExtension(client) {
  console.log('\n[1/9] pgvector extension availability');
  const available = await client.$queryRaw`
    SELECT default_version FROM pg_available_extensions WHERE name = 'vector'
  `;
  if (available.length === 0) {
    return {
      ok: false,
      reason:
        'pgvector is NOT available for installation on this database. ' +
        'Enable it in the Neon Console before running the migration.',
    };
  }
  const installed = await client.$queryRaw`
    SELECT extversion FROM pg_extension WHERE extname = 'vector'
  `;
  if (installed.length === 0) {
    console.log(
      `  pgvector ${available[0].default_version} is available but not yet installed. ` +
        `The migration will install it.`
    );
  } else {
    console.log(`  pgvector ${installed[0].extversion} is already installed.`);
  }
  return { ok: true };
}

async function checkMigrationHistory(client) {
  console.log('\n[2/9] Migration history');
  if (!(await tableExists(client, '_prisma_migrations'))) {
    return {
      ok: false,
      reason: '_prisma_migrations table is missing. Run the initial migration first.',
    };
  }
  const rows = await client.$queryRaw`
    SELECT migration_name FROM "_prisma_migrations"
    WHERE finished_at IS NOT NULL ORDER BY finished_at ASC
  `;
  if (rows.length === 0) {
    return {
      ok: false,
      reason: 'No completed migrations recorded. Confirm this is the intended starting state.',
    };
  }
  const names = rows.map((r) => r.migration_name);
  console.log(`  Applied: ${names.join(', ')}`);
  const EXPECTED_BASELINE = '20260716164950_init';
  if (!names.includes(EXPECTED_BASELINE)) {
    return {
      ok: false,
      reason: `Expected baseline migration "${EXPECTED_BASELINE}" is not recorded. Found: [${names.join(', ')}].`,
    };
  }
  console.log(`  Baseline "${EXPECTED_BASELINE}" present.`);
  return { ok: true };
}

async function checkBaselineTablesAndColumns(client) {
  console.log('\n[3/9] Baseline tables and columns');

  const errors = [];
  for (const t of ['User', 'File']) {
    if (!(await tableExists(client, t))) errors.push(`Table "${t}" is missing.`);
  }
  if (errors.length > 0) return { ok: false, reason: errors.join(' ') };

  const userCols = await client.$queryRaw`
    SELECT column_name, data_type, is_nullable FROM information_schema.columns
    WHERE table_schema='public' AND table_name='User'
  `;
  const user = Object.fromEntries(userCols.map((c) => [c.column_name, c]));
  const USER_REQUIRED = {
    id: { data_type: 'text', is_nullable: 'NO' },
    email: { data_type: 'text', is_nullable: 'NO' },
    password: { data_type: 'text', is_nullable: 'NO' },
    name: { data_type: 'text', is_nullable: 'NO' },
    created_at: { data_type: 'timestamp without time zone', is_nullable: 'NO' },
    updated_at: { data_type: 'timestamp without time zone', is_nullable: 'NO' },
  };
  for (const [name, spec] of Object.entries(USER_REQUIRED)) {
    const c = user[name];
    if (!c) errors.push(`User.${name} missing.`);
    else if (c.data_type !== spec.data_type || c.is_nullable !== spec.is_nullable) {
      errors.push(
        `User.${name} type/nullability "${c.data_type}"/"${c.is_nullable}", expected "${spec.data_type}"/"${spec.is_nullable}".`
      );
    }
  }

  const fileCols = await client.$queryRaw`
    SELECT column_name, data_type, is_nullable FROM information_schema.columns
    WHERE table_schema='public' AND table_name='File'
  `;
  const file = Object.fromEntries(fileCols.map((c) => [c.column_name, c]));
  const FILE_REQUIRED = {
    id: { data_type: 'text', is_nullable: 'NO' },
    userId: { data_type: 'text', is_nullable: 'NO' },
    fileName: { data_type: 'text', is_nullable: 'NO' },
    filePath: { data_type: 'text', is_nullable: 'NO' },
    fileType: { data_type: 'text', is_nullable: 'NO' },
    extractedText: { data_type: 'text', is_nullable: 'YES' },
    aiSummary: { data_type: 'text', is_nullable: 'YES' },
    topicTags: { data_type: 'text', is_nullable: 'YES' },
    uploadedAt: { data_type: 'timestamp without time zone', is_nullable: 'NO' },
  };
  for (const [name, spec] of Object.entries(FILE_REQUIRED)) {
    const c = file[name];
    if (!c) errors.push(`File.${name} missing.`);
    else if (c.data_type !== spec.data_type || c.is_nullable !== spec.is_nullable) {
      errors.push(
        `File.${name} type/nullability "${c.data_type}"/"${c.is_nullable}", expected "${spec.data_type}"/"${spec.is_nullable}".`
      );
    }
  }

  if (errors.length > 0) return { ok: false, reason: errors.join(' ') };
  console.log('  User and File baseline columns verified.');
  return { ok: true };
}

async function collectSchemaState(client) {
  const tablesRows = await client.$queryRaw`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema='public' AND table_name IN ('User','File','DocumentChunk')
  `;
  const tables = new Set(tablesRows.map((r) => r.table_name));

  let fileCols = {};
  if (tables.has('File')) {
    const rows = await client.$queryRaw`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema='public' AND table_name='File'
    `;
    fileCols = Object.fromEntries(rows.map((c) => [c.column_name, c]));
  }

  const enumRows = await client.$queryRaw`
    SELECT e.enumlabel FROM pg_enum e
    JOIN pg_type t      ON e.enumtypid = t.oid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname='FileStatus' AND n.nspname='public'
    ORDER BY e.enumsortorder
  `;
  const enumLabels = enumRows.map((r) => r.enumlabel);

  const PROCESSING_COLS = [
    'processingError',
    'processingStartedAt',
    'processedAt',
    'leaseId',
    'leaseExpiresAt',
  ];
  const presentProcessing = PROCESSING_COLS.filter((c) => fileCols[c]);

  return { tables, fileCols, enumLabels, presentProcessing };
}

async function checkCollectiveState(client) {
  console.log('\n[4/9] Collective schema state');
  const state = await collectSchemaState(client);
  const classification = classifySchemaState(state);

  if (classification.kind === 'PRE_MIGRATION') {
    console.log('  State: PRE_MIGRATION (all new objects absent).');
    return { ok: true, kind: 'PRE_MIGRATION' };
  }
  if (classification.kind === 'POST_MIGRATION') {
    console.log('  State: POST_MIGRATION (all new objects present).');
    return { ok: true, kind: 'POST_MIGRATION' };
  }
  return {
    ok: false,
    kind: 'MIXED',
    reason:
      `Schema is in a mixed state. ${classification.reasons.join('; ')}. ` +
      `Resolve manually (see README §8.7). Do not run the migration.`,
  };
}

async function verifyFileStatusCompatible(client) {
  console.log('\n[5/9] File.status and FileStatus enum compatibility');
  const cols = await client.$queryRaw`
    SELECT udt_name, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema='public' AND table_name='File' AND column_name='status'
  `;
  if (cols.length === 0) return { ok: false, reason: 'File.status missing in POST_MIGRATION state.' };
  const col = cols[0];
  if (col.udt_name !== 'FileStatus') {
    return { ok: false, reason: `File.status udt "${col.udt_name}", expected FileStatus.` };
  }

  const schemaRows = await client.$queryRaw`
    SELECT n.nspname AS type_schema, t.typname AS type_name
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.oid = (
      SELECT a.atttypid FROM pg_attribute a
      WHERE a.attrelid = 'public."File"'::regclass
        AND a.attname = 'status'
        AND NOT a.attisdropped
    )
  `;
  if (schemaRows.length === 0) {
    return { ok: false, reason: 'Could not resolve the type of File.status via catalog.' };
  }
  if (schemaRows[0].type_schema !== 'public' || schemaRows[0].type_name !== 'FileStatus') {
    return {
      ok: false,
      reason:
        `File.status type is "${schemaRows[0].type_schema}"."${schemaRows[0].type_name}", ` +
        `expected "public"."FileStatus".`,
    };
  }

  if (col.is_nullable !== 'NO') {
    return { ok: false, reason: 'File.status must be NOT NULL.' };
  }
  if (!String(col.column_default || '').includes('PENDING')) {
    return { ok: false, reason: `File.status default "${col.column_default}", expected PENDING.` };
  }

  const enumRows = await client.$queryRaw`
    SELECT e.enumlabel FROM pg_enum e
    JOIN pg_type t      ON e.enumtypid = t.oid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname='FileStatus' AND n.nspname='public'
    ORDER BY e.enumsortorder
  `;
  const labels = enumRows.map((r) => r.enumlabel);
  const EXPECTED = ['PENDING', 'PROCESSING', 'READY', 'FAILED'];
  if (labels.length !== EXPECTED.length || !labels.every((l, i) => l === EXPECTED[i])) {
    return { ok: false, reason: `FileStatus labels [${labels.join(', ')}], expected [${EXPECTED.join(', ')}].` };
  }
  console.log('  File.status compatible.');
  return { ok: true };
}

async function verifyProcessingColumnsCompatible(client) {
  console.log('\n[6/9] Processing and lease columns compatibility');
  const cols = await client.$queryRaw`
    SELECT column_name, data_type, is_nullable FROM information_schema.columns
    WHERE table_schema='public' AND table_name='File'
      AND column_name IN ('processingError','processingStartedAt','processedAt','leaseId','leaseExpiresAt')
  `;
  const byName = Object.fromEntries(cols.map((c) => [c.column_name, c]));
  const EXPECTED = {
    processingError: { data_type: 'text', is_nullable: 'YES' },
    processingStartedAt: { data_type: 'timestamp without time zone', is_nullable: 'YES' },
    processedAt: { data_type: 'timestamp without time zone', is_nullable: 'YES' },
    leaseId: { data_type: 'text', is_nullable: 'YES' },
    leaseExpiresAt: { data_type: 'timestamp without time zone', is_nullable: 'YES' },
  };
  for (const [name, spec] of Object.entries(EXPECTED)) {
    const c = byName[name];
    if (!c) return { ok: false, reason: `File.${name} missing.` };
    if (c.data_type !== spec.data_type || c.is_nullable !== spec.is_nullable) {
      return {
        ok: false,
        reason: `File.${name} type/nullability "${c.data_type}"/"${c.is_nullable}", expected "${spec.data_type}"/"${spec.is_nullable}".`,
      };
    }
  }
  console.log('  Processing and lease columns compatible.');
  return { ok: true };
}

async function verifyFileIndexes(client) {
  console.log('\n[7/9] File indexes created by the migration');

  const a = await verifyIndexDefinition(
    client,
    'public',
    'File',
    'File_userId_status_idx',
    ['userId', 'status'],
    { unique: false }
  );
  if (!a.ok) return a;

  const b = await verifyIndexDefinition(
    client,
    'public',
    'File',
    'File_status_leaseExpiresAt_idx',
    ['status', 'leaseExpiresAt'],
    { unique: false }
  );
  if (!b.ok) return b;

  console.log(
    `  File_userId_status_idx key columns: [${a.info.keyColumns.map((c) => c.column_name).join(', ')}]`
  );
  console.log(
    `  File_status_leaseExpiresAt_idx key columns: [${b.info.keyColumns
      .map((c) => c.column_name)
      .join(', ')}]`
  );
  return { ok: true };
}

async function verifyDocumentChunkFully(client) {
  console.log('\n[8/9] DocumentChunk full schema compatibility');

  const cols = await client.$queryRaw`
    SELECT column_name, data_type, udt_name, is_nullable
    FROM information_schema.columns
    WHERE table_schema='public' AND table_name='DocumentChunk'
  `;
  const byName = Object.fromEntries(cols.map((c) => [c.column_name, c]));
  const EXPECTED = {
    id: { data_type: 'text', is_nullable: 'NO' },
    fileId: { data_type: 'text', is_nullable: 'NO' },
    content: { data_type: 'text', is_nullable: 'NO' },
    chunkIndex: { data_type: 'integer', is_nullable: 'NO' },
    embedding: { udt_name: 'vector', is_nullable: 'YES' },
    createdAt: { data_type: 'timestamp without time zone', is_nullable: 'NO' },
  };
  for (const [name, spec] of Object.entries(EXPECTED)) {
    const c = byName[name];
    if (!c) return { ok: false, reason: `DocumentChunk.${name} missing.` };
    if (spec.udt_name && c.udt_name !== spec.udt_name) {
      return { ok: false, reason: `DocumentChunk.${name} udt "${c.udt_name}", expected "${spec.udt_name}".` };
    }
    if (spec.data_type && c.data_type !== spec.data_type) {
      return { ok: false, reason: `DocumentChunk.${name} type "${c.data_type}", expected "${spec.data_type}".` };
    }
    if (c.is_nullable !== spec.is_nullable) {
      return {
        ok: false,
        reason: `DocumentChunk.${name} nullability "${c.is_nullable}", expected "${spec.is_nullable}".`,
      };
    }
  }

  const pkNameRows = await client.$queryRaw`
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public."DocumentChunk"'::regclass
      AND c.contype = 'p'
  `;
  if (pkNameRows.length !== 1 || pkNameRows[0].conname !== 'DocumentChunk_pkey') {
    return { ok: false, reason: `PK name "${pkNameRows[0]?.conname}", expected "DocumentChunk_pkey".` };
  }
  const pkCheck = await verifyIndexDefinition(
    client,
    'public',
    'DocumentChunk',
    'DocumentChunk_pkey',
    ['id'],
    { unique: true }
  );
  if (!pkCheck.ok) return { ok: false, reason: `Primary key check failed: ${pkCheck.reason}` };

  const uniqCheck = await verifyIndexDefinition(
    client,
    'public',
    'DocumentChunk',
    'DocumentChunk_fileId_chunkIndex_key',
    ['fileId', 'chunkIndex'],
    { unique: true }
  );
  if (!uniqCheck.ok) return { ok: false, reason: `Unique index check failed: ${uniqCheck.reason}` };

  const fileIdIdx = await verifyIndexDefinition(
    client,
    'public',
    'DocumentChunk',
    'DocumentChunk_fileId_idx',
    ['fileId'],
    { unique: false }
  );
  if (!fileIdIdx.ok) return { ok: false, reason: `DocumentChunk_fileId_idx check failed: ${fileIdIdx.reason}` };

  const fkRows = await client.$queryRaw`
    SELECT
      c.conname,
      c.confdeltype AS delete_action,
      c.confupdtype AS update_action,
      t.relname     AS ref_table,
      n.nspname     AS ref_schema
    FROM pg_constraint c
    JOIN pg_class t      ON t.oid = c.confrelid
    JOIN pg_namespace n  ON n.oid = t.relnamespace
    WHERE c.conrelid = 'public."DocumentChunk"'::regclass
      AND c.contype = 'f'
  `;
  if (fkRows.length !== 1) {
    return { ok: false, reason: `Expected exactly one FK on public."DocumentChunk", found ${fkRows.length}.` };
  }
  const fk = fkRows[0];
  if (fk.conname !== 'DocumentChunk_fileId_fkey') {
    return { ok: false, reason: `FK name "${fk.conname}", expected "DocumentChunk_fileId_fkey".` };
  }
  if (fk.ref_schema !== 'public' || fk.ref_table !== 'File') {
    return {
      ok: false,
      reason: `FK references "${fk.ref_schema}"."${fk.ref_table}", expected "public"."File".`,
    };
  }
  if (fk.delete_action !== 'c') {
    return { ok: false, reason: `FK delete action "${fk.delete_action}", expected CASCADE ('c').` };
  }
  if (fk.update_action !== 'c') {
    return { ok: false, reason: `FK update action "${fk.update_action}", expected CASCADE ('c').` };
  }

  const fkColsCheck = await verifyForeignKeyColumns(
    client,
    'public',
    'DocumentChunk',
    'DocumentChunk_fileId_fkey',
    ['fileId'],
    ['id']
  );
  if (!fkColsCheck.ok) {
    return { ok: false, reason: `FK column mapping check failed: ${fkColsCheck.reason}` };
  }

  const hnswCheck = await verifyHnswIndex(
    client,
    'public',
    'DocumentChunk',
    'DocumentChunk_embedding_hnsw_idx',
    'embedding',
    'vector_cosine_ops'
  );
  if (!hnswCheck.ok) return { ok: false, reason: `HNSW check failed: ${hnswCheck.reason}` };

  const dimRows = await client.$queryRaw`
    SELECT a.atttypmod FROM pg_attribute a
    WHERE a.attrelid = 'public."DocumentChunk"'::regclass
      AND a.attname = 'embedding'
      AND NOT a.attisdropped
  `;
  if (dimRows.length === 0) return { ok: false, reason: 'Could not read embedding metadata.' };
  if (dimRows[0].atttypmod !== 768) {
    return {
      ok: false,
      reason: `DocumentChunk.embedding dimension ${dimRows[0].atttypmod}, expected 768.`,
    };
  }

  console.log('  DocumentChunk fully compatible (including FK column mapping).');
  return { ok: true };
}

async function verifyVectorDimensionMatchesConfig(client) {
  console.log('\n[9/9] Embedding dimension matches configuration');
  const hasChunk = await tableExists(client, 'DocumentChunk');
  if (!hasChunk) return { ok: true };
  const dimRows = await client.$queryRaw`
    SELECT a.atttypmod FROM pg_attribute a
    WHERE a.attrelid = 'public."DocumentChunk"'::regclass
      AND a.attname = 'embedding'
      AND NOT a.attisdropped
  `;
  if (dimRows.length === 0) return { ok: false, reason: 'Could not read embedding dimension.' };
  if (dimRows[0].atttypmod !== env.GEMINI_EMBEDDING_DIMENSIONS) {
    return {
      ok: false,
      reason: `Existing dimension ${dimRows[0].atttypmod}, config ${env.GEMINI_EMBEDDING_DIMENSIONS}.`,
    };
  }
  console.log(`  Dimension ${dimRows[0].atttypmod} matches configuration.`);
  return { ok: true };
}

// ===============================================================
// Orchestration
// ===============================================================

export async function runPreflight() {
  console.log('==============================================');
  console.log('MindVault preflight — fail-closed target check');
  console.log('==============================================');

  const gate = evaluatePreflightGate(env);
  if (!gate.ok) {
    console.error(`\nPREFLIGHT FAILED (gate): ${gate.reason}\n`);
    return 2;
  }

  console.log('\n[0/9] Target validation');
  const targets = validateTargets(env.DATABASE_URL, env.DIRECT_URL, env.EXPECTED_TEST_DB_HOSTS);
  if (!targets.ok) {
    for (const e of targets.errors) console.error(`  ✘ ${e}`);
    return 2;
  }
  console.log(`  DATABASE_URL host: ${redactHost(targets.dbTarget.host)}`);
  console.log(`  DIRECT_URL  host:  ${redactHost(targets.directTarget.host)}`);
  console.log(`  Database:          ${targets.directTarget.database}`);
  console.log(`  Allow-list:        ${env.EXPECTED_TEST_DB_HOSTS.join(', ')}`);

  const client = makeMigrationClient();
  try {
    const results = [];
    results.push(await checkExtension(client));
    results.push(await checkMigrationHistory(client));
    results.push(await checkBaselineTablesAndColumns(client));

    const collective = await checkCollectiveState(client);
    results.push(collective);

    if (collective.ok && collective.kind === 'POST_MIGRATION') {
      results.push(await verifyFileStatusCompatible(client));
      results.push(await verifyProcessingColumnsCompatible(client));
      results.push(await verifyFileIndexes(client));
      results.push(await verifyDocumentChunkFully(client));
      results.push(await verifyVectorDimensionMatchesConfig(client));
    }

    const failed = results.find((r) => !r.ok);
    if (failed) {
      console.error(`\nPREFLIGHT FAILED: ${failed.reason}\n`);
      return 2;
    }

    console.log('\n==============================================');
    console.log('PREFLIGHT PASSED — safe to proceed.');
    console.log('==============================================\n');
    return 0;
  } finally {
    await client.$disconnect();
  }
}

function isEntryPoint() {
  if (typeof process.argv[1] !== 'string') return false;
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  runPreflight()
    .then((code) => {
      if (typeof code === 'number') process.exitCode = code;
    })
    .catch((err) => {
      console.error('\nPREFLIGHT CRASHED:', err.message);
      process.exitCode = 2;
    });
}

export { makeMigrationClient };