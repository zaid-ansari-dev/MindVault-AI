import { answerQuestion } from '../services/ragService.js';

const MAX_QUERY_LENGTH = 2000;

export const chatQuery = async (req, res, next) => {
  try {
    const { query } = req.body || {};
    const userId = req.userId;

    if (!query || typeof query !== 'string' || query.trim().length === 0) {
      return res.status(400).json({ message: 'Please provide a question.' });
    }

    const trimmed = query.trim();
    if (trimmed.length > MAX_QUERY_LENGTH) {
      return res.status(400).json({
        message: `Question is too long (max ${MAX_QUERY_LENGTH} characters).`,
      });
    }

    const result = await answerQuestion(userId, trimmed);
    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};