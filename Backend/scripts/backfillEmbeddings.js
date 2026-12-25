#!/usr/bin/env node

import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';
import '../src/config/env.js';
import prisma from '../src/config/database.js';
import { runBackfill } from '../src/services/backfillService.js';

function sanitize(message) {
  if (typeof message !== 'string') return '';
  return message.replace(/[A-Za-z]:\\[^\s"']+|\/[^\s"']+/g, '[path]');
}

async function main() {
  const dryRun = new Set(process.argv.slice(2)).has('--dry-run');
  return runBackfill({ dryRun });
}

function isEntryPoint() {
  if (typeof process.argv[1] !== 'string') return false;
  try {
    const invoked = realpathSync(process.argv[1]);
    const current = fileURLToPath(import.meta.url);
    return invoked === current;
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  main()
    .then(({ failed }) => {
      if (failed > 0) process.exitCode = 1;
    })
    .catch((err) => {
      console.error('Backfill crashed:', sanitize(err.message));
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}

export { main, isEntryPoint };