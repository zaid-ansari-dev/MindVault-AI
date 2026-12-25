import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

try {
  const result = await prisma.file.updateMany({
    where: {
      id: 'cmx3du5f40001o3g8m9qny8y7',
      fileName: 'mindvault-test.txt.txt',
    },
    data: {
      fileName: 'mindvault-test.txt',
    },
  });

  if (result.count !== 1) {
    throw new Error(`Expected 1 matching record, updated ${result.count}. No further action taken.`);
  }

  console.log('FILENAME CORRECTED SUCCESSFULLY');

  const file = await prisma.file.findUnique({
    where: { id: 'cmx3du5f40001o3g8m9qny8y7' },
    select: { id: true, fileName: true },
  });

  console.log(file);
} catch (error) {
  console.error('CORRECTION FAILED:', error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
