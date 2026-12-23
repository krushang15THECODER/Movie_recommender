import path from "node:path";
import { fileURLToPath } from "node:url";
import "dotenv/config";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "../..");

export default {
    port: Number(process.env.PORT) || 3000,
    databaseUrl: (process.env.DATABASE_URL || "").trim(),
    embeddingProvider: (process.env.EMBEDDING_PROVIDER || "auto").toLowerCase(),
    hfEmbeddingModel: process.env.HF_EMBEDDING_MODEL || "Xenova/all-MiniLM-L6-v2",
    ollamaBaseUrl: (process.env.OLLAMA_BASE_URL || "http://localhost:11434").trim(),
    ollamaEmbeddingModel: process.env.OLLAMA_EMBEDDING_MODEL || "nomic-embed-text",
    geminiApiKey: (process.env.GEMINI_API_KEY || "").trim(),
    geminiEmbeddingModel: process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001",
    openaiApiKey: (process.env.OPENAI_API_KEY || "").trim(),
    openaiEmbeddingModel: process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small",
    tmdbApiKey: (process.env.TMDB_API_KEY || "").trim(),
    tmdbBearerToken: (process.env.TMDB_BEARER_TOKEN || "").trim(),
    dataPath: path.join(ROOT_DIR, "data", "movies.json"),
    cachePath: path.join(ROOT_DIR, "data", "embeddings.cache.json"),
    schemaPath: path.join(ROOT_DIR, "sql", "schema.sql"),
};
