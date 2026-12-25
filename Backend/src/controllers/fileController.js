import { getDocumentProxy, extractText } from 'unpdf';
import prisma from '../config/database.js';
import { readFileBuffer, safeUnlink } from '../utils/fileUtils.js';
import { processDocument } from '../services/documentProcessingService.js';

const FILE_SELECT = {
  id: true,
  fileName: true,
  fileType: true,
  aiSummary: true,
  topicTags: true,
  status: true,
  processingError: true,
  processedAt: true,
  uploadedAt: true,
};

function looksLikePdf(buffer) {
  if (buffer.length < 5) return false;
  return (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  );
}

function looksLikeBinaryText(buffer) {
  const probe = buffer.subarray(0, Math.min(512, buffer.length));
  for (const b of probe) {
    if (b === 0x00) return true;
  }
  return false;
}

async function extractTextFromBuffer(buffer, fileType) {
  if (fileType === 'pdf') {
    if (!looksLikePdf(buffer)) {
      throw new Error('File content is not a valid PDF');
    }
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: true });
    return text || '';
  }
  if (looksLikeBinaryText(buffer)) {
    throw new Error('File content does not look like plain text');
  }
  return buffer.toString('utf-8');
}

export const uploadFile = async (req, res, next) => {
  let fileRowCreated = false;

  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const userId = req.userId;
    const filePath = req.file.path;
    const mimetype = req.file.mimetype;
    const originalname = req.file.originalname;
    const fileType = mimetype === 'application/pdf' ? 'pdf' : 'txt';

    let extractedText = '';
    try {
      const buffer = await readFileBuffer(filePath);
      extractedText = await extractTextFromBuffer(buffer, fileType);
    } catch (extractErr) {
      await safeUnlink(filePath);
      return res.status(400).json({
        message:
          'Could not read the file. It may be corrupted, unsupported, or not a real PDF/TXT.',
      });
    }

    if (!extractedText || extractedText.trim().length < 10) {
      await safeUnlink(filePath);
      return res.status(400).json({
        message:
          'The file contains no extractable text. Scanned or image-only PDFs are not supported.',
      });
    }

    const newFile = await prisma.file.create({
      data: {
        userId,
        fileName: originalname,
        filePath,
        fileType,
        extractedText,
        status: 'PENDING',
      },
    });
    fileRowCreated = true;

    try {
      await processDocument(newFile.id);
    } catch (processingErr) {
      console.warn(
        `[fileController] Processing failed for ${newFile.id}: ${processingErr.message}`
      );
    }

    const finalFile = await prisma.file.findUnique({
      where: { id: newFile.id },
      select: FILE_SELECT,
    });

    const isReady = finalFile.status === 'READY';
    return res.status(201).json({
      message: isReady
        ? 'File uploaded and processed successfully'
        : 'File uploaded but processing failed. You can retry.',
      file: finalFile,
    });
  } catch (error) {
    if (!fileRowCreated && req.file && req.file.path) {
      try {
        await safeUnlink(req.file.path);
      } catch {
        /* ignore */
      }
    }
    next(error);
  }
};

export const getTimeline = async (req, res, next) => {
  try {
    const files = await prisma.file.findMany({
      where: { userId: req.userId },
      orderBy: { uploadedAt: 'desc' },
      select: FILE_SELECT,
    });
    return res.status(200).json(files);
  } catch (error) {
    next(error);
  }
};

export const deleteFile = async (req, res, next) => {
  try {
    const { id } = req.params;

    const file = await prisma.file.findFirst({
      where: { id, userId: req.userId },
    });
    if (!file) {
      return res.status(404).json({ message: 'File not found or unauthorized' });
    }

    try {
      await safeUnlink(file.filePath);
    } catch (unlinkErr) {
      console.error(
        `[fileController] Disk unlink failed for ${file.id}: ${unlinkErr.message}`
      );
    }

    await prisma.file.delete({ where: { id } });
    return res.status(200).json({ message: 'File deleted successfully' });
  } catch (error) {
    next(error);
  }
};

export const reprocessFile = async (req, res, next) => {
  try {
    const { id } = req.params;

    const file = await prisma.file.findFirst({
      where: { id, userId: req.userId },
    });
    if (!file) {
      return res.status(404).json({ message: 'File not found or unauthorized' });
    }
    if (!file.extractedText || file.extractedText.trim().length < 10) {
      return res.status(400).json({
        message: 'This file has no extractable text to process.',
      });
    }

    try {
      await processDocument(file.id);
    } catch (processingErr) {
      console.warn(
        `[fileController] Reprocess failed for ${file.id}: ${processingErr.message}`
      );
    }

    const finalFile = await prisma.file.findUnique({
      where: { id },
      select: FILE_SELECT,
    });

    return res.status(200).json({
      message:
        finalFile.status === 'READY'
          ? 'File reprocessed successfully'
          : 'Reprocessing failed. Check processingError for details.',
      file: finalFile,
    });
  } catch (error) {
    next(error);
  }
};