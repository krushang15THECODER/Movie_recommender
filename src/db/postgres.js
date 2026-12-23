import pg from "pg";
import pgvector from "pgvector/pg";

const { Pool } = pg;

export function createPool(databaseUrl) {
    const pool = new Pool({
        connectionString: databaseUrl,
        ssl: databaseUrl.includes("localhost") || databaseUrl.includes("127.0.0.1")
            ? false
            : { rejectUnauthorized: false },
    });

    pool.on("connect", async (client) => {
        await pgvector.registerType(client);
    });

    pool.on("error", (err) => {
        console.error("Unexpected PostgreSQL pool error:", err.message);
    });

    return pool;
}
