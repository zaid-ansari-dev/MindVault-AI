#!/usr/bin/env node

// Guarded test-branch migration command.
// 1. Rejects NODE_ENV=production.
// 2. Requires ALLOW_DB_MIGRATION=true.
// 3. Requires EXPECTED_TEST_DB_HOSTS non-empty.
// 4. Runs the full preflight (target + schema).
// 5. Only then invokes `prisma migrate deploy`.
//
// Uses the SAME env that the parent process received. Invoke with
// `npx dotenv-cli -e .env.branch-test -- npm run migrate:test`.

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';
import '../src/config/env.js';
import { env } from '../src/config/env.js';
import { evaluatePreflightGate, runPreflight } from './preflightDbCheck.js';

function refuse(reason) {
  console.error(`\nTEST-MIGRATION REFUSED: ${reason}\n`);
  return 2;
}

async function main() {
  const gate = evaluatePreflightGate(env);
  if (!gate.ok) return refuse(gate.reason);

  console.log('Gate passed. Running preflight...\n');
  const code = await runPreflight();
  if (code !== 0) return refuse(`Preflight failed with exit code ${code}.`);

  console.log('Preflight passed. Invoking `prisma migrate deploy`...\n');
  const command =
  process.platform === 'win32'
    ? (process.env.ComSpec || 'cmd.exe')
    : 'npx';

const args =
  process.platform === 'win32'
    ? ['/d', '/s', '/c', 'npx.cmd prisma migrate deploy']
    : ['prisma', 'migrate', 'deploy'];

const child = spawn(command, args, {
  stdio: 'inherit',
  env: process.env,
});

  return new Promise((resolve) => {
    child.on('error', (err) => {
      console.error('Failed to spawn prisma:', err.message);
      resolve(2);
    });
    child.on('exit', (exitCode) => {
      if (exitCode !== 0) {
        console.error(`\nprisma migrate deploy exited with code ${exitCode}.`);
        resolve(exitCode ?? 1);
      } else {
        console.log('\nMigration complete.');
        resolve(0);
      }
    });
  });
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
  main()
    .then((code) => {
      if (typeof code === 'number') process.exitCode = code;
    })
    .catch((err) => {
      console.error('Test-migration crashed:', err.message);
      process.exitCode = 2;
    });
}

export { main };