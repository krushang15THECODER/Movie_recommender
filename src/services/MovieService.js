import fs from "node:fs";
import crypto from "node:crypto";
import Movie from "../models/Movie.js";
import MovieData from "../models/MovieData.js";
import MovieMatch from "../models/MovieMatch.js";

export class MovieNotFoundError extends Error {
    constructor(title) {
        super(`Movie not found: ${title}`);
        this.name = "MovieNotFoundError";
        this.statusCode = 404;
    }
}

export class ValidationError extends Error {
    constructor(message) {
        super(message);
        this.name = "ValidationError";
        this.statusCode = 400;
    }
}

export class MovieService {
    constructor({ embeddingModel, dataPath, cachePath = null, repository = null }) {
        this.embeddingModel = embeddingModel;
        this.dataPath = dataPath;
        this.cachePath = cachePath;
        this.repository = repository;
        this.movies = [];
        this.movieCount = 0;
    }

    async initializeMovies() {
        if (this.repository) {
            this.movieCount = await this.repository.count();
            return this.movieCount;
        }

        const raw = fs.readFileSync(this.dataPath, "utf8");
        const movieDataList = JSON.parse(raw).map(
            (item) => new MovieData(item.title, item.description)
        );

        const descriptions = movieDataList.map((m) => m.description);
        if (typeof this.embeddingModel.fit === "function") {
            this.embeddingModel.fit(descriptions);
        }

        const dataHash = crypto.createHash("sha256").update(raw).digest("hex");
        const providerName = this.embeddingModel.name || "custom";

        const cachedVectors = this.loadCache(providerName, dataHash, movieDataList.length);
        let embeddings;

        if (cachedVectors) {
            embeddings = cachedVectors;
        } else {
            if (typeof this.embeddingModel.embedBatch === "function") {
                embeddings = await this.embeddingModel.embedBatch(descriptions);
            } else {
                embeddings = [];
                for (const desc of descriptions) {
                    embeddings.push(await this.embeddingModel.embed(desc));
                }
            }
            this.saveCache(providerName, dataHash, embeddings);
        }

        this.movies = movieDataList.map(
            (movieData, i) => new Movie(movieData.title, movieData.description, embeddings[i])
        );
        this.movieCount = this.movies.length;

        return this.movieCount;
    }

    loadCache(providerName, dataHash, expectedCount) {
        if (!this.cachePath || !fs.existsSync(this.cachePath)) {
            return null;
        }
        try {
            const cached = JSON.parse(fs.readFileSync(this.cachePath, "utf8"));
            if (
                cached.provider === providerName &&
                cached.dataHash === dataHash &&
                Array.isArray(cached.embeddings) &&
                cached.embeddings.length === expectedCount
            ) {
                return cached.embeddings;
            }
        } catch {
            // Ignore corrupted cache and recompute
        }
        return null;
    }

    saveCache(providerName, dataHash, embeddings) {
        if (!this.cachePath) return;
        try {
            fs.writeFileSync(
                this.cachePath,
                JSON.stringify({ provider: providerName, dataHash, embeddings }),
                "utf8"
            );
        } catch {
            // Non-fatal if cache cannot be written
        }
    }

    async getAllMovies() {
        if (this.repository) {
            return this.repository.listMovies(200);
        }
        return this.movies.map((m) => m.toJSON());
    }

    async search(query, limit = 3, options = {}) {
        if (!query || typeof query !== "string" || query.trim() === "") {
            throw new ValidationError("Query parameter 'q' is required.");
        }
        const cleanQuery = query.trim();
        const k = this.normalizeLimit(limit);
        const mode = options.mode === "vector" ? "vector" : "hybrid";
        const filters = options.filters || {};
        const userQueryEmbedding = await this.embeddingModel.embed(cleanQuery);

        if (this.repository) {
            if (mode === "vector") {
                return this.repository.searchByEmbedding(userQueryEmbedding, k, filters);
            }
            return this.repository.searchHybrid(cleanQuery, userQueryEmbedding, k, filters);
        }

        const lowerQuery = cleanQuery.toLowerCase();
        const matches = this.movies.map((movie) => {
            const vectorSim = this.cosineSimilarity(userQueryEmbedding, movie.embedding);
            const titleMatch = movie.title.toLowerCase() === lowerQuery
                ? 1.0
                : (movie.title.toLowerCase().includes(lowerQuery) ? 0.35 : 0.0);
            const score = mode === "hybrid" ? vectorSim + titleMatch : vectorSim;
            return new MovieMatch(movie.title, movie.description, score);
        });

        this.sortBySimilarity(matches);
        return matches.slice(0, k).map((m) => m.toJSON());
    }

    async similarMovies(title, limit = 3) {
        if (!title || typeof title !== "string" || title.trim() === "") {
            throw new ValidationError("Query parameter 'title' is required.");
        }
        const k = this.normalizeLimit(limit);

        if (this.repository) {
            const selected = await this.repository.findByTitle(title.trim());
            if (!selected) {
                throw new MovieNotFoundError(title.trim());
            }
            if (!selected.embedding) {
                throw new ValidationError(`Movie '${title.trim()}' has no embedding vector.`);
            }
            return this.repository.findSimilarToMovie(selected, k);
        }

        const selectedMovie = this.findMovie(title.trim());

        const matches = [];
        for (const movie of this.movies) {
            if (movie.title.toLowerCase() === selectedMovie.title.toLowerCase()) {
                continue;
            }
            const similarity = this.cosineSimilarity(selectedMovie.embedding, movie.embedding);
            matches.push(new MovieMatch(movie.title, movie.description, similarity));
        }

        this.sortBySimilarity(matches);
        return matches.slice(0, k).map((m) => m.toJSON());
    }

    findMovie(title) {
        const target = title.toLowerCase();
        const found = this.movies.find((movie) => movie.title.toLowerCase() === target);
        if (!found) {
            throw new MovieNotFoundError(title);
        }
        return found;
    }

    normalizeLimit(limit) {
        const parsed = Number(limit);
        if (!Number.isInteger(parsed) || parsed < 1) {
            return 3;
        }
        return Math.min(parsed, 20);
    }

    cosineSimilarity(a, b) {
        if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) {
            return 0.0;
        }

        let dotProduct = 0.0;
        let normA = 0.0;
        let normB = 0.0;

        for (let i = 0; i < a.length; i++) {
            dotProduct += a[i] * b[i];
            normA += a[i] * a[i];
            normB += b[i] * b[i];
        }

        if (normA === 0 || normB === 0) {
            return 0.0;
        }

        return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
    }

    sortBySimilarity(matches) {
        matches.sort((first, second) => second.match - first.match);
    }
}
