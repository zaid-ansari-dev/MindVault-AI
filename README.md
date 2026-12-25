# MindVault AI

An AI-powered personal learning archive that helps you organize your learning materials, track your documents, and interact with your knowledge through an AI-powered study assistant.

## Features

- **User Authentication:** Account registration, login, logout, and protected API routes.
- **Document Upload:** Upload PDF and TXT learning materials.
- **Learning Library:** View uploaded documents, processing status, AI summaries, and topic tags.
- **AI Document Processing:** Extract document text, generate summaries, and organize content.
- **RAG-Based Study Assistant:** Ask questions about your uploaded materials using retrieval-augmented generation.
- **Semantic Retrieval:** Chunk documents, generate embeddings, and store them using PostgreSQL with pgvector.
- **Secure Backend:** Cookie-based authentication, CSRF protection, and user-specific document access.

## Tech Stack

### Frontend

- React
- Vite
- CSS

### Backend

- Node.js
- Express.js
- Prisma ORM
- PostgreSQL
- pgvector

### AI

- Google Gemini API
- Text embeddings
- Retrieval-Augmented Generation (RAG)

## Project Structure

```text
MindVault-AI/
├── learning-timeline-backend/
│   ├── prisma/
│   ├── scripts/
│   ├── src/
│   ├── tests/
│   └── package.json
│
├── mindvault-frontend/
│   ├── public/
│   ├── src/
│   └── package.json
│
├── .gitignore
└── README.md
```

## Getting Started

### Prerequisites

- Node.js and npm
- PostgreSQL database with pgvector support
- Google Gemini API key

### 1. Clone the repository

```bash
git clone https://github.com/zaid-ansari-dev/MindVault-AI.git
cd MindVault-AI
```

### 2. Setup the Backend

```bash
cd learning-timeline-backend
npm install
```

Create a local `.env` file using `.env.example` as a reference and configure your database connection, JWT secret, and Gemini API key.

Generate Prisma Client and apply database migrations:

```bash
npx prisma generate
npx prisma migrate deploy
```

Start the backend:

```bash
npm run dev
```

### 3. Setup the Frontend

Open another terminal:

```bash
cd mindvault-frontend
npm install
npm run dev
```

The Vite development server proxies API requests to the backend at `http://localhost:5000`.

### 4. Run Backend Tests

```bash
cd learning-timeline-backend
npm test
```

## Environment Variables

Refer to `learning-timeline-backend/.env.example` for the required backend configuration.

Never commit actual environment files, API keys, database credentials, or JWT secrets.

## Current Scope

The application currently supports authentication, document uploads, the learning library, and document-grounded AI chat. Full-text document reading and frontend-integrated document deletion remain future integrations.

## Author

**Zaid Ansari**

GitHub: [zaid-ansari-dev](https://github.com/zaid-ansari-dev)
