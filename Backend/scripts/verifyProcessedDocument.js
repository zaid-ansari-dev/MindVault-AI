import prisma from '../src/config/database.js';

const fileId = 'cmugkrbss0002o3k073vmgmji';

try {
  const file = await prisma.file.findUnique({
    where: { id: fileId },
    select: {
      id: true,
      fileName: true,
      status: true,
      processedAt: true,
      processingError: true,
      aiSummary: true,
      topicTags: true,
    },
  });

  if (!file) {
    console.log('DOCUMENT NOT FOUND');
  } else {
    const chunkCount = await prisma.documentChunk.count({
      where: { fileId },
    });

    console.log('DATABASE VERIFICATION:');
    console.log({
      fileName: file.fileName,
      status: file.status,
      chunkCount,
      summaryGenerated: Boolean(file.aiSummary),
      tagsGenerated: Boolean(file.topicTags),
      processedAt: file.processedAt,
      processingError: file.processingError,
    });
  }
} catch (error) {
  console.error('VERIFICATION FAILED:', error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
