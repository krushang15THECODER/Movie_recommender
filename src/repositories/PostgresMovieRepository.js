import pgvector from "pgvector/pg";

export default class PostgresMovieRepository {
    constructor(pool) {
        this.pool = pool;
    }

    async count() {
        const { rows } = await this.pool.query("SELECT COUNT(*)::int AS count FROM movies");
        return rows[0].count;
    }

    async getExistingTmdbIds() {
        const { rows } = await this.pool.query(
            "SELECT tmdb_id FROM movies WHERE tmdb_id IS NOT NULL AND embedding IS NOT NULL"
        );
        return new Set(rows.map((r) => r.tmdb_id));
    }

    async listMovies(limit = 200) {
        const { rows } = await this.pool.query(
            `SELECT tmdb_id, title, overview AS description, genres, release_date, vote_average, poster_path
             FROM movies
             ORDER BY popularity DESC, vote_count DESC
             LIMIT $1`,
            [limit]
        );
        return rows;
    }

    async findByTitle(title) {
        const { rows } = await this.pool.query(
            `SELECT id, tmdb_id, title, overview AS description, genres, release_date, vote_average, poster_path, embedding
             FROM movies
             WHERE LOWER(title) = LOWER($1)
             LIMIT 1`,
            [title]
        );
        return rows[0] || null;
    }

    buildFilterClause(filters = {}, startIndex = 3) {
        const clauses = [];
        const params = [];
        let idx = startIndex;

        if (filters.genre && String(filters.genre).trim() !== "") {
            clauses.push(`EXISTS (SELECT 1 FROM unnest(genres) g WHERE LOWER(g) = LOWER($${idx}))`);
            params.push(String(filters.genre).trim());
            idx++;
        }
        if (filters.minRating != null && !Number.isNaN(Number(filters.minRating))) {
            clauses.push(`vote_average >= $${idx}`);
            params.push(Number(filters.minRating));
            idx++;
        }
        if (filters.yearFrom != null && Number.isInteger(Number(filters.yearFrom))) {
            clauses.push(`EXTRACT(YEAR FROM release_date) >= $${idx}`);
            params.push(Number(filters.yearFrom));
            idx++;
        }

        return {
            sql: clauses.length > 0 ? `AND ${clauses.join(" AND ")}` : "",
            params,
            nextIndex: idx,
        };
    }

    async searchByEmbedding(queryEmbedding, limit = 3, filters = {}) {
        const filter = this.buildFilterClause(filters, 3);
        const { rows } = await this.pool.query(
            `SELECT
                tmdb_id,
                title,
                overview AS description,
                genres,
                release_date,
                vote_average,
                poster_path,
                ROUND((1 - (embedding <=> $1))::numeric, 4)::float AS similarity,
                'semantic'::text AS match_type
             FROM movies
             WHERE embedding IS NOT NULL ${filter.sql}
             ORDER BY embedding <=> $1
             LIMIT $2`,
            [pgvector.toSql(queryEmbedding), limit, ...filter.params]
        );
        return rows;
    }

    /**
     * Hybrid search combining:
     * 1. Semantic vector similarity (pgvector HNSW)
     * 2. PostgreSQL full-text search (tsvector GIN) + exact/partial title matching
     * 3. Reciprocal Rank Fusion (RRF, k = 60) + exact title boost
     */
    async searchHybrid(queryText, queryEmbedding, limit = 3, filters = {}) {
        const filter = this.buildFilterClause(filters, 4);
        const candidatePool = Math.max(limit * 5, 40);
        const limitParamIdx = filter.nextIndex;
        const poolParamIdx = filter.nextIndex + 1;

        const sql = `
            WITH vector_hits AS (
                SELECT
                    id,
                    (1 - (embedding <=> $1))::float AS cosine_sim,
                    ROW_NUMBER() OVER (ORDER BY embedding <=> $1) AS v_rank
                FROM movies
                WHERE embedding IS NOT NULL ${filter.sql}
                ORDER BY embedding <=> $1
                LIMIT $${poolParamIdx}
            ),
            fts_hits AS (
                SELECT
                    id,
                    (LOWER(title) = LOWER($2)) AS is_exact_title,
                    ROW_NUMBER() OVER (
                        ORDER BY
                            (LOWER(title) = LOWER($2)) DESC,
                            (title ILIKE $3) DESC,
                            ts_rank_cd(search_vector, websearch_to_tsquery('english', $2)) DESC,
                            popularity DESC
                    ) AS f_rank
                FROM movies
                WHERE (
                    search_vector @@ websearch_to_tsquery('english', $2)
                    OR title ILIKE $3
                ) ${filter.sql}
                LIMIT $${poolParamIdx}
            ),
            fused AS (
                SELECT
                    COALESCE(v.id, f.id) AS movie_id,
                    COALESCE(v.cosine_sim, 0)::float AS cosine_sim,
                    COALESCE(f.is_exact_title, false) AS is_exact_title,
                    (v.id IS NOT NULL) AS in_vector,
                    (f.id IS NOT NULL) AS in_fts,
                    (
                        COALESCE(1.0 / (60.0 + v.v_rank), 0.0) +
                        COALESCE(0.35 / (60.0 + f.f_rank), 0.0) +
                        CASE WHEN COALESCE(f.is_exact_title, false) THEN 1.0 ELSE 0.0 END
                    )::float AS rrf_score
                FROM vector_hits v
                FULL OUTER JOIN fts_hits f ON v.id = f.id
            )
            SELECT
                m.tmdb_id,
                m.title,
                m.overview AS description,
                m.genres,
                m.release_date,
                m.vote_average,
                m.poster_path,
                ROUND(fused.cosine_sim::numeric, 4)::float AS similarity,
                ROUND(fused.rrf_score::numeric, 6)::float AS rrf_score,
                CASE
                    WHEN fused.is_exact_title THEN 'exact'
                    WHEN fused.in_vector AND fused.in_fts THEN 'hybrid'
                    WHEN fused.in_fts THEN 'keyword'
                    ELSE 'semantic'
                END AS match_type
            FROM fused
            JOIN movies m ON m.id = fused.movie_id
            ORDER BY fused.rrf_score DESC, fused.cosine_sim DESC
            LIMIT $${limitParamIdx}
        `;

        const { rows } = await this.pool.query(sql, [
            pgvector.toSql(queryEmbedding),
            queryText,
            `%${queryText}%`,
            ...filter.params,
            limit,
            candidatePool,
        ]);
        return rows;
    }

    async findSimilarToMovie(movie, limit = 3) {
        const { rows } = await this.pool.query(
            `SELECT
                tmdb_id,
                title,
                overview AS description,
                genres,
                release_date,
                vote_average,
                poster_path,
                ROUND((1 - (embedding <=> $1))::numeric, 4)::float AS similarity
             FROM movies
             WHERE embedding IS NOT NULL AND id <> $2
             ORDER BY embedding <=> $1
             LIMIT $3`,
            [pgvector.toSql(movie.embedding), movie.id, limit]
        );
        return rows;
    }

    async upsertBatch(moviesWithEmbeddings) {
        if (moviesWithEmbeddings.length === 0) return 0;

        const client = await this.pool.connect();
        try {
            await client.query("BEGIN");
            const sql = `
                INSERT INTO movies (
                    tmdb_id, title, overview, genres, tagline, keywords,
                    release_date, vote_average, vote_count, popularity, poster_path,
                    embedding_text, embedding, search_vector
                )
                VALUES (
                    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
                    setweight(to_tsvector('english', COALESCE($2, '')), 'A') ||
                    setweight(to_tsvector('english', COALESCE(array_to_string($4::text[], ' '), '')), 'B') ||
                    setweight(to_tsvector('english', COALESCE($3, '')), 'C')
                )
                ON CONFLICT (tmdb_id) DO UPDATE SET
                    title = EXCLUDED.title,
                    overview = EXCLUDED.overview,
                    genres = EXCLUDED.genres,
                    tagline = EXCLUDED.tagline,
                    keywords = EXCLUDED.keywords,
                    release_date = EXCLUDED.release_date,
                    vote_average = EXCLUDED.vote_average,
                    vote_count = EXCLUDED.vote_count,
                    popularity = EXCLUDED.popularity,
                    poster_path = EXCLUDED.poster_path,
                    embedding_text = EXCLUDED.embedding_text,
                    embedding = EXCLUDED.embedding,
                    search_vector = EXCLUDED.search_vector
            `;

            for (const m of moviesWithEmbeddings) {
                await client.query(sql, [
                    m.tmdb_id,
                    m.title,
                    m.overview,
                    m.genres,
                    m.tagline || "",
                    m.keywords,
                    m.release_date || null,
                    m.vote_average || 0,
                    m.vote_count || 0,
                    m.popularity || 0,
                    m.poster_path || "",
                    m.embedding_text,
                    pgvector.toSql(m.embedding),
                ]);
            }

            await client.query("COMMIT");
            return moviesWithEmbeddings.length;
        } catch (err) {
            await client.query("ROLLBACK");
            throw err;
        } finally {
            client.release();
        }
    }
}
