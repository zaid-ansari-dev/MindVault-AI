// Import env first so dotenv.config() runs before any module-evaluation
// side effect that reads process.env.
import { env, validateProductionConfig } from './config/env.js';

import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';

import { ensureUploadDir } from './utils/fileUtils.js';
import { mountCsrf } from './middleware/csrf.js';
import prisma from './config/database.js';
import authRoutes from './routes/authRoutes.js';
import fileRoutes from './routes/fileRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import { notFoundHandler, errorHandler } from './middleware/errorMiddleware.js';

const app = express();

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.use(
  cors({
    origin: env.CORS_ORIGIN,
    credentials: true,
  })
);

// CSRF middleware. No-op when CSRF_ENABLED=false. Must be mounted after
// cookieParser so it can read the CSRF session/token cookies.
mountCsrf(app);

app.get('/api/health', (req, res) => {
  res.status(200).json({ message: 'Server is running!' });
});

app.use('/api/auth', authRoutes);
app.use('/api/files', fileRoutes);
app.use('/api/chat', chatRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

async function start() {
  // Fail fast in production if cookies/CSRF/origins are misconfigured.
  validateProductionConfig();

  await ensureUploadDir();

  const server = app.listen(env.PORT, () => {
    console.log(`Server running on http://localhost:${env.PORT}`);
  });

  const shutdown = async (signal) => {
    console.log(`\n${signal} received. Shutting down...`);
    server.close(async () => {
      try {
        await prisma.$disconnect();
      } catch (err) {
        console.error('Prisma disconnect error:', err.message);
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});