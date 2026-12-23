import fs from "node:fs";
import config from "../src/config/env.js";
import { createPool } from "../src/db/postgres.js";

async function main() {
    if (!config.databaseUrl) {
        throw new Error("DATABASE_URL is not set in .env");
    }

    const sql = fs.readFileSync(config.schemaPath, "utf8");
    const pool = createPool(config.databaseUrl);

    try {
        await pool.query(sql);
        console.log("Database schema initialized successfully (pgvector + movies table + HNSW index).");
    } finally {
        await pool.end();
    }
}

main().catch((err) => {
    console.error("Failed to initialize database:", err.message);
    process.exit(1);
});
