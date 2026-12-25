import { PrismaClient } from '@prisma/client';

const db = new PrismaClient({ log: ['error'] });

try {
  const result = await db.$queryRaw`SELECT 1 AS ok`;
  console.log('DATABASE CONNECTION SUCCESSFUL:', result);
} catch (error) {
  console.error('DATABASE CONNECTION FAILED:', error.message);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
