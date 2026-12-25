-- ============================================================
-- MindVault AI — add pgvector + DocumentChunk + FileStatus
-- Non-destructive. Idempotent. Safe to re-run after partial failure.
-- No CONCURRENTLY operations.
-- ============================================================

-- 1. Enable pgvector (idempotent).
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. FileStatus enum (idempotent via DO block).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'FileStatus') THEN
    CREATE TYPE "FileStatus" AS ENUM ('PENDING', 'PROCESSING', 'READY', 'FAILED');
  END IF;
END $$;

-- 3. Add processing + lease columns to File (idempotent).
ALTER TABLE "File"
  ADD COLUMN IF NOT EXISTS "status"              "FileStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "processingError"     TEXT,
  ADD COLUMN IF NOT EXISTS "processingStartedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "processedAt"         TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "leaseId"             TEXT,
  ADD COLUMN IF NOT EXISTS "leaseExpiresAt"      TIMESTAMP(3);

-- 4. Compound indexes supporting RAG filtering and lease recovery.
CREATE INDEX IF NOT EXISTS "File_userId_status_idx"
  ON "File"("userId", "status");

CREATE INDEX IF NOT EXISTS "File_status_leaseExpiresAt_idx"
  ON "File"("status", "leaseExpiresAt");

-- 5. DocumentChunk table with a nullable 768-dim vector column.
CREATE TABLE IF NOT EXISTS "DocumentChunk" (
  "id"         TEXT          NOT NULL,
  "fileId"     TEXT          NOT NULL,
  "content"    TEXT          NOT NULL,
  "chunkIndex" INTEGER       NOT NULL,
  "embedding"  vector(768),
  "createdAt"  TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "DocumentChunk_pkey" PRIMARY KEY ("id")
);

-- 6. Uniqueness + lookup indexes (idempotent).
CREATE UNIQUE INDEX IF NOT EXISTS "DocumentChunk_fileId_chunkIndex_key"
  ON "DocumentChunk"("fileId", "chunkIndex");

CREATE INDEX IF NOT EXISTS "DocumentChunk_fileId_idx"
  ON "DocumentChunk"("fileId");

-- 7. Cascade FK (idempotent via DO block).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'DocumentChunk_fileId_fkey'
  ) THEN
    ALTER TABLE "DocumentChunk"
      ADD CONSTRAINT "DocumentChunk_fileId_fkey"
      FOREIGN KEY ("fileId") REFERENCES "File"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 8. HNSW index for cosine similarity search.
CREATE INDEX IF NOT EXISTS "DocumentChunk_embedding_hnsw_idx"
  ON "DocumentChunk"
  USING hnsw ("embedding" vector_cosine_ops);