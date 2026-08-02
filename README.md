# 🧠 MindVault AI

> **AI-powered learning platform that transforms academic documents into an intelligent knowledge base.**

MindVault AI is a full-stack application designed to help students organize, understand, and interact with their study materials using Artificial Intelligence.

Users can upload academic PDFs, automatically generate AI summaries, organize documents chronologically, and ask questions about their uploaded notes using Google's Gemini API.

> **Project Status:** 🚧 Active Development

---

# 📖 Overview

MindVault AI aims to become an intelligent study companion for students.

Instead of simply storing files, the platform transforms uploaded documents into searchable knowledge by combining PDF processing, AI-powered summarization, and conversational question answering.

The current version focuses on building a secure and scalable backend architecture while the frontend is actively being developed.

---

# ✨ Features

## ✅ Implemented

### 🔐 Authentication & Security

- JWT Authentication
- HTTP-only Cookie Authentication
- Password Hashing using bcrypt
- Protected API Routes

### 🌐 REST API

- User Authentication
- File Management
- AI Endpoints
- Document Processing APIs

### 📄 File Processing

- PDF Upload
- PDF Text Extraction
- File Storage

### 🗄️ Database

- PostgreSQL
- Prisma ORM

### 🤖 Artificial Intelligence

- Google Gemini API Integration
- AI-powered Document Summarization
- AI-powered Question Answering

### 🏗️ Backend Architecture

- MVC Architecture
- Modular Express.js Structure
- Middleware-based Request Handling
- Centralized Error Handling

---

## 🚧 Currently In Progress

- React Frontend
- Timeline Dashboard
- AI Chat Interface
- Source Citation System
- Intelligent Search
- Full-stack Deployment

---

# 🛠️ Tech Stack

## Frontend

- React
- Tailwind CSS

## Backend

- Node.js
- Express.js

## Database

- PostgreSQL
- Prisma ORM

## Authentication

- JWT
- HTTP-only Cookies
- bcrypt

## Artificial Intelligence

- Google Gemini API

## File Processing

- Multer
- pdf-parse

---

# 🏛️ Architecture

```text
                 React Frontend
                        │
                        ▼
               Express REST API
                        │
        ┌───────────────┼────────────────┐
        │               │                │
 Authentication     File Upload      AI Services
        │               │                │
        └───────────────┼────────────────┘
                        │
               PostgreSQL Database
                  (Prisma ORM)
```

---

# 🚀 Future Roadmap

- 📚 Timeline-based Learning Dashboard
- 💬 Conversational AI Chat
- 📖 Source-aware AI Responses
- 🔍 Semantic Search
- ☁️ Cloud Deployment
- ⚡ Performance Optimization

---

# 📌 Current Status

🚧 **Active Development**

### Backend

- ✅ Functional
- ✅ Authentication
- ✅ REST APIs
- ✅ AI Integration
- ✅ PostgreSQL Database
- ✅ PDF Processing

### Frontend

- 🚧 Currently Under Development

### Deployment

- 🚧 Planned

---

# 🎯 Vision

MindVault AI is being built to become more than just a notes application.

The long-term vision is to provide students with an AI-powered learning workspace where study materials can be uploaded, organized, summarized, searched, and explored through natural language conversations while maintaining clear references to the original source documents.

---

## 👨‍💻 Author

**Zaid Ansari**

Backend-focused Software Developer

GitHub: https://github.com/zaid-ansari-dev
