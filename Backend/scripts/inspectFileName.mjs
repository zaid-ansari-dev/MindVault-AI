import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

try {
  const rows = await prisma.file.findMany({
    where: {
      fileName: { contains: 'mindvault-test' },
    },
    select: {
      id: true,
      fileName: true,
    },
  });

  console.log('MATCHING DATABASE FILENAMES:', rows);
} catch (error) {
  console.error('DATABASE QUERY FAILED:', error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
