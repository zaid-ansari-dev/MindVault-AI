import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test_placeholder',
      DIRECT_URL: 'postgresql://test:test@localhost:5432/test_placeholder',
      JWT_SECRET: 'test-jwt-secret-not-real-min-32-chars-long',
      GEMINI_API_KEY: 'test-gemini-key-not-real',
      GEMINI_EMBEDDING_DIMENSIONS: '768',
      CORS_ORIGIN: 'http://localhost:5173',
    },
  },
});