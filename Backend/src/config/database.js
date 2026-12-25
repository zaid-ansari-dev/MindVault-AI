// IMPORTANT: import env first so dotenv.config() runs before PrismaClient
// is constructed and before any service reads env.* at module-evaluation time.
import './env.js';

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

export default prisma;