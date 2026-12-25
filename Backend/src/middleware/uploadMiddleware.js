import multer from 'multer';
import { env } from '../config/env.js';
import { UPLOAD_DIR_ABS, buildStorageFileName } from '../utils/fileUtils.js';

const ALLOWED_MIMES = new Set(['application/pdf', 'text/plain']);
const ALLOWED_EXTS = new Set(['.pdf', '.txt']);

function getExtension(name) {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

function fileFilter(req, file, cb) {
  const ext = getExtension(file.originalname || '');
  if (!ALLOWED_MIMES.has(file.mimetype) || !ALLOWED_EXTS.has(ext)) {
    const err = new Error('Only PDF and TXT files are allowed');
    err.status = 400;
    return cb(err);
  }
  return cb(null, true);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR_ABS),
  filename: (req, file, cb) => cb(null, buildStorageFileName(file.originalname)),
});

const upload = multer({
  storage,
  limits: { fileSize: env.MAX_UPLOAD_BYTES },
  fileFilter,
});

export default upload;