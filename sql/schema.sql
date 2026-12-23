CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS movies (
    id              BIGSERIAL PRIMARY KEY,
    tmdb_id         INTEGER UNIQUE,
    title           TEXT NOT NULL,
    overview        TEXT NOT NULL,
    genres          TEXT[] NOT NULL DEFAULT '{}',
    tagline         TEXT DEFAULT '',
    keywords        TEXT[] NOT NULL DEFAULT '{}',
    release_date    DATE,
    vote_average    REAL DEFAULT 0,
    vote_count      INTEGER DEFAULT 0,
    popularity      REAL DEFAULT 0,
    poster_path     TEXT DEFAULT '',
    embedding_text  TEXT NOT NULL,
    embedding       vector(384),
    search_vector   tsvector,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Fast approximate nearest-neighbor cosine similarity index
CREATE INDEX IF NOT EXISTS movies_embedding_hnsw_idx
    ON movies USING hnsw (embedding vector_cosine_ops);

-- Helpful index for filtering by popularity / rating
CREATE INDEX IF NOT EXISTS movies_vote_count_idx
    ON movies (vote_count DESC, popularity DESC);

-- Exact / case-insensitive title lookup index
CREATE INDEX IF NOT EXISTS movies_title_lower_idx
    ON movies (LOWER(title));

-- Full-text search GIN index
CREATE INDEX IF NOT EXISTS movies_search_vector_idx
    ON movies USING gin (search_vector);
