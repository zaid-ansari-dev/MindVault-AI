import express from 'express';
import { protect } from '../middleware/authMiddleware.js';
import upload from '../middleware/uploadMiddleware.js';
import {
  uploadFile,
  getTimeline,
  deleteFile,
  reprocessFile,
} from '../controllers/fileController.js';

const router = express.Router();

router.use(protect);

router.post('/', upload.single('file'), uploadFile);
router.get('/', getTimeline);
router.delete('/:id', deleteFile);
router.post('/:id/reprocess', reprocessFile);

export default router;