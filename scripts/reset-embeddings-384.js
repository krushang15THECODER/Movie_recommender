import config from "../src/config/env.js";
import { createPool } from "../src/db/postgres.js";

async function main() {
    if (!config.databaseUrl) {
        throw new Error("DATABASE_URL is not set in .env");
    }

    const pool = createPool(config.databaseUrl);
    try {
        await pool.query("DROP INDEX IF EXISTS movies_embedding_hnsw_idx;");
        await pool.query("UPDATE movies SET embedding = NULL;");
        await pool.query("ALTER TABLE movies ALTER COLUMN embedding TYPE vector(384);");
        await pool.query(`
            CREATE INDEX IF NOT EXISTS movies_embedding_hnsw_idx
            ON movies USING hnsw (embedding vector_cosine_ops);
        `);
        console.log("Reset movies.embedding column to vector(384) for HuggingFace (Xenova/all-MiniLM-L6-v2).");
    } finally {
        await pool.end();
    }
}

main().catch((err) => {
    console.error("Failed to reset embeddings to 384-dim:", err.message);
    process.exit(1);
});
