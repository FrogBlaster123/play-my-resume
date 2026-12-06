---
title: CHI Explorer
subtitle: Document Intelligence Engine (RAG)
role: AI/ML Engineer
dates: Apr '26 – Aug '26
tech: [Python, PyMuPDF, NumPy, Gemini API, sentence-transformers]
order: 1
---
- Architected a Retrieval-Augmented Generation pipeline on **Google Gemini** to query gigabytes of academic literature (ACM CHI proceedings).
- Built a memory-safe PDF ingestion system with **Python generators** and **PyMuPDF**, streaming 1–2 GB documents without RAM overflow.
- Designed a strict-boundary chunking algorithm that binds text blocks to PDF page coordinates, giving exact page-level citations.
- Implemented an in-memory vector store with **sentence-transformers** and pure **NumPy** cosine similarity, plus a fault-tolerant API client with exponential backoff for 429 rate limits.
