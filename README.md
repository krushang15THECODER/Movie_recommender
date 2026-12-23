# Semantic Movie Recommendation Engine

A Node.js + Express semantic movie search and recommendation app powered by vector embeddings and **PostgreSQL + `pgvector`** (with an automatic local `movies.json` + TF-IDF fallback when `DATABASE_URL` is not set).

## Features

* **PostgreSQL + `pgvector` HNSW index** for fast, production-ready cosine similarity search.
* **Rich Embedding Text**: Combines `Title`, `Genres`, `Tagline`, `Keywords`, and `Overview` into one vector.
* **TMDB Ingestion Pipeline** (`scripts/ingest-tmdb.js`):
  * Supports **Kaggle TMDB CSVs** (including the 900k+ Full TMDB Movies Dataset) via streaming parser.
  * Supports **TMDB API** directly.
  * Automatically skips any movie without a valid `overview`.

## Setup & Run (PostgreSQL + TMDB)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and fill in:
   * `DATABASE_URL` (e.g., Neon, Supabase, or local Docker `pgvector/pgvector:pg16`)
   * `OPENAI_API_KEY`
3. Initialize the database schema (`pgvector` extension, `movies` table, HNSW index):
   ```bash
   npm run db:init
   ```
4. Ingest TMDB movies (only movies with an `overview` are kept):
   * **From a Kaggle TMDB CSV:**
     ```bash
     npm run ingest -- --source=csv --file=data/TMDB_movie_dataset_v11.csv --limit=5000 --min-votes=100
     ```
   * **From the TMDB API** (requires `TMDB_BEARER_TOKEN` or `TMDB_API_KEY` in `.env`):
     ```bash
     npm run ingest -- --source=api --pages=25 --min-votes=100
     ```
5. Start the server:
   ```bash
   npm start
   ```
   Open `http://localhost:3000`.

## Run Tests

```bash
npm test
```
