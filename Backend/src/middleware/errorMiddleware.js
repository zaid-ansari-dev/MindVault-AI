import multer from 'multer';
import { Prisma } from '@prisma/client';
import { env } from '../config/env.js';

export function notFoundHandler(req, res) {
  return res.status(404).json({ message: 'Route not found' });
}

// Central error handler. Must have 4 args for Express to recognise it.
export function errorHandler(err, req, res, _next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ message: 'File is too large' });
    }
    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ message: 'Unexpected file field' });
    }
    return res.status(400).json({ message: 'Upload error' });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return res.status(409).json({ message: 'Duplicate record' });
    }
    if (err.code === 'P2025') {
      return res.status(404).json({ message: 'Record not found' });
    }
    if (env.NODE_ENV !== 'production') {
      console.error('[Prisma error]', err.code, err.message);
    }
    return res.status(500).json({ message: 'Database error' });
  }

    if (err?.code === 'GEMINI_API_ERROR') {
    const status = [429, 503, 504].includes(err.status)
      ? err.status
      : 502;

    console.error('[Gemini API error]', err.message);

    return res.status(status).json({
      message:
        status === 503 || status === 429
          ? 'The AI service is temporarily unavailable. Please try again shortly.'
          : status === 504
            ? 'The AI service took too long to respond. Please try again.'
            : 'The AI service could not complete your request. Please try again.',
    });
  }

  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Invalid JSON in request body' });
  }

  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Invalid JSON in request body' });
  }

  const status = err.status || err.statusCode || 500;
  const isServerError = status >= 500;

  if (isServerError) {
    console.error('[ERROR]', err);
  }

  return res.status(status).json({
    message: isServerError
      ? 'Internal Server Error'
      : err.message || 'Request failed',
  });
}