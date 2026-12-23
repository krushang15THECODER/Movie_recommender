import OpenAI from "openai";
import { GoogleGenAI } from "@google/genai";
import { pipeline } from "@huggingface/transformers";

/**
 * In-process HuggingFace Transformers.js embedding provider (free, unlimited, 384-dim).
 * Works both locally and in cloud deployments with zero external API keys.
 */
export class HuggingFaceEmbeddingProvider {
    constructor(model = "Xenova/all-MiniLM-L6-v2") {
        this.model = model;
        this.name = `huggingface:${model}`;
        this.extractorPromise = null;
    }

    async getExtractor() {
        if (!this.extractorPromise) {
            this.extractorPromise = pipeline("feature-extraction", this.model);
        }
        return this.extractorPromise;
    }

    async embed(text) {
        const vectors = await this.embedBatch([text]);
        return vectors[0];
    }

    async embedBatch(texts) {
        if (texts.length === 0) return [];
        const extractor = await this.getExtractor();
        const output = await extractor(texts, { pooling: "mean", normalize: true });
        return output.tolist();
    }
}

/**
 * Local Ollama embedding provider (free, unlimited, 768-dim with nomic-embed-text).
 */
export class OllamaEmbeddingProvider {
    constructor(baseUrl = "http://localhost:11434", model = "nomic-embed-text") {
        this.baseUrl = baseUrl.replace(/\/+$/, "");
        this.model = model;
        this.name = `ollama:${model}`;
    }

    async embed(text) {
        const vectors = await this.embedBatch([text]);
        return vectors[0];
    }

    async embedBatch(texts) {
        if (texts.length === 0) return [];
        const response = await fetch(`${this.baseUrl}/api/embed`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                model: this.model,
                input: texts,
            }),
        });

        if (!response.ok) {
            const errText = await response.text();
            throw new Error(`Ollama embed error (${response.status}): ${errText}`);
        }

        const data = await response.json();
        return data.embeddings;
    }
}

/**
 * Google Gemini embedding provider using @google/genai (1536-dim by default for pgvector).
 */
export class GeminiEmbeddingProvider {
    constructor(apiKey, model = "gemini-embedding-001", outputDimensionality = 1536) {
        if (!apiKey) {
            throw new Error("GEMINI_API_KEY is required for GeminiEmbeddingProvider.");
        }
        this.client = new GoogleGenAI({ apiKey });
        this.model = model;
        this.outputDimensionality = outputDimensionality;
        this.name = `gemini:${model}`;
    }

    async embed(text) {
        const response = await this.client.models.embedContent({
            model: this.model,
            contents: text,
            config: { outputDimensionality: this.outputDimensionality },
        });
        return response.embeddings[0].values;
    }

    async embedBatch(texts) {
        if (texts.length === 0) return [];
        const response = await this.client.models.embedContent({
            model: this.model,
            contents: texts,
            config: { outputDimensionality: this.outputDimensionality },
        });
        return response.embeddings.map((item) => item.values);
    }
}

/**
 * OpenAI embedding provider supporting single and batched embedding calls.
 */
export class OpenAIEmbeddingProvider {
    constructor(apiKey, model = "text-embedding-3-small") {
        if (!apiKey) {
            throw new Error("OPENAI_API_KEY is required for OpenAIEmbeddingProvider.");
        }
        this.client = new OpenAI({ apiKey });
        this.model = model;
        this.name = `openai:${model}`;
    }

    async embed(text) {
        const response = await this.client.embeddings.create({
            model: this.model,
            input: text,
        });
        return response.data[0].embedding;
    }

    async embedBatch(texts) {
        if (texts.length === 0) return [];
        const response = await this.client.embeddings.create({
            model: this.model,
            input: texts,
        });
        return response.data.map((item) => item.embedding);
    }
}

/**
 * Zero-dependency local TF-IDF embedding provider.
 * Useful for local development and testing without an API key.
 */
export class LocalTfIdfEmbeddingProvider {
    constructor() {
        this.name = "local:tfidf";
        this.vocabulary = new Map();
        this.idf = [];
    }

    tokenize(text) {
        return String(text)
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, " ")
            .split(/\s+/)
            .filter((token) => token.length > 1);
    }

    fit(documents) {
        const docFreq = new Map();
        const totalDocs = documents.length;

        for (const doc of documents) {
            const uniqueTokens = new Set(this.tokenize(doc));
            for (const token of uniqueTokens) {
                docFreq.set(token, (docFreq.get(token) || 0) + 1);
            }
        }

        this.vocabulary.clear();
        this.idf = [];
        let index = 0;

        for (const [token, df] of docFreq.entries()) {
            this.vocabulary.set(token, index++);
            this.idf.push(Math.log((totalDocs + 1) / (df + 1)) + 1);
        }
    }

    vectorize(text) {
        const tokens = this.tokenize(text);
        const vector = new Array(this.vocabulary.size).fill(0);
        if (tokens.length === 0 || this.vocabulary.size === 0) {
            return vector;
        }

        const termCounts = new Map();
        for (const token of tokens) {
            if (this.vocabulary.has(token)) {
                termCounts.set(token, (termCounts.get(token) || 0) + 1);
            }
        }

        for (const [token, count] of termCounts.entries()) {
            const idx = this.vocabulary.get(token);
            const tf = count / tokens.length;
            vector[idx] = tf * this.idf[idx];
        }

        return vector;
    }

    async embed(text) {
        return this.vectorize(text);
    }

    async embedBatch(texts) {
        if (this.vocabulary.size === 0) {
            this.fit(texts);
        }
        return texts.map((text) => this.vectorize(text));
    }
}

/**
 * Factory that selects the configured embedding provider.
 */
export function createEmbeddingProvider({
    embeddingProvider,
    hfEmbeddingModel,
    ollamaBaseUrl,
    ollamaEmbeddingModel,
    geminiApiKey,
    geminiEmbeddingModel,
    openaiApiKey,
    openaiEmbeddingModel,
}) {
    if (embeddingProvider === "huggingface" || embeddingProvider === "hf") {
        return new HuggingFaceEmbeddingProvider(hfEmbeddingModel);
    }
    if (embeddingProvider === "ollama") {
        return new OllamaEmbeddingProvider(ollamaBaseUrl, ollamaEmbeddingModel);
    }
    if (embeddingProvider === "gemini") {
        return new GeminiEmbeddingProvider(geminiApiKey, geminiEmbeddingModel);
    }
    if (embeddingProvider === "openai") {
        return new OpenAIEmbeddingProvider(openaiApiKey, openaiEmbeddingModel);
    }
    if (embeddingProvider === "local") {
        return new LocalTfIdfEmbeddingProvider();
    }
    // "auto": prefer Gemini if configured, then OpenAI, otherwise fall back to local TF-IDF
    if (geminiApiKey && geminiApiKey.trim() !== "") {
        return new GeminiEmbeddingProvider(geminiApiKey, geminiEmbeddingModel);
    }
    if (openaiApiKey && openaiApiKey.trim() !== "") {
        return new OpenAIEmbeddingProvider(openaiApiKey, openaiEmbeddingModel);
    }
    return new LocalTfIdfEmbeddingProvider();
}
