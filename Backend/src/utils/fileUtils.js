import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';
import { env } from '../config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

export const UPLOAD_DIR_ABS = path.isAbsolute(env.UPLOAD_DIR)
  ? env.UPLOAD_DIR
  : path.resolve(PROJECT_ROOT, env.UPLOAD_DIR);

export async function ensureUploadDir() {
  await fs.mkdir(UPLOAD_DIR_ABS, { recursive: true });
}

export function sanitizeFileName(originalName) {
  const base = path.basename(originalName || 'file');
  const cleaned = base
    .replace(/[^\w.\-() ]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+/, '');
  return cleaned.slice(0, 200) || 'file';
}

export function buildStorageFileName(originalName) {
  const safe = sanitizeFileName(originalName);
  const stamp = Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  return `${stamp}_${rand}_${safe}`;
}

export async function safeUnlink(absolutePath) {
  try {
    await fs.unlink(absolutePath);
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
}

export async function readFileBuffer(absolutePath) {
  return fs.readFile(absolutePath);
}

export function redactPath(message) {
  if (typeof message !== 'string') return message;
  return message.replace(/[A-Za-z]:\\[^\s"']+|\/[^\s"']+/g, '[path]');
}