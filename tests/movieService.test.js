import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LocalTfIdfEmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import {
    MovieService,
    MovieNotFoundError,
    ValidationError,
} from "../src/services/MovieService.js";
import {
    buildEmbeddingText,
    parseStringList,
    hasValidOverview,
} from "../src/utils/movieText.js";
import {
    precisionAtK,
    recallAtK,
    mrr,
    ndcgAtK,
} from "../src/utils/metrics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.resolve(__dirname, "../data/movies.json");

describe("MovieService", () => {
    let service;

    beforeEach(async () => {
        service = new MovieService({
            embeddingModel: new LocalTfIdfEmbeddingProvider(),
            dataPath: DATA_PATH,
        });
        await service.initializeMovies();
    });

    it("loads all 30 movies from movies.json", () => {
        assert.equal(service.movieCount, 30);
    });

    it("finds space survival movies for a space query", async () => {
        const results = await service.search("astronaut stranded in space", 3);
        assert.equal(results.length, 3);
        const titles = results.map((r) => r.title);
        assert.ok(
            titles.includes("Gravity") || titles.includes("The Martian"),
            `Expected Gravity or The Martian in ${titles.join(", ")}`
        );
    });

    it("returns similar movies excluding the selected title", async () => {
        const results = await service.similarMovies("Interstellar", 3);
        assert.equal(results.length, 3);
        assert.ok(results.every((r) => r.title !== "Interstellar"));
    });

    it("throws MovieNotFoundError for unknown title", async () => {
        await assert.rejects(
            () => service.similarMovies("Nonexistent Movie 12345"),
            MovieNotFoundError
        );
    });

    it("throws ValidationError for empty search query", async () => {
        await assert.rejects(() => service.search("   "), ValidationError);
    });

    it("computes cosine similarity safely for edge cases", () => {
        assert.equal(service.cosineSimilarity([1, 0], [1, 0]), 1);
        assert.equal(service.cosineSimilarity([1, 0], [0, 1]), 0);
        assert.equal(service.cosineSimilarity([0, 0], [1, 1]), 0);
        assert.equal(service.cosineSimilarity([1, 2], [1]), 0);
    });
});

describe("movieText helpers", () => {
    it("filters out missing or too-short overviews", () => {
        assert.equal(hasValidOverview(""), false);
        assert.equal(hasValidOverview(null), false);
        assert.equal(hasValidOverview("Short"), false);
        assert.equal(
            hasValidOverview("A group of astronauts travel through a wormhole searching for a new home."),
            true
        );
    });

    it("parses comma-separated and JSON-formatted genre strings", () => {
        assert.deepEqual(parseStringList("Action, Sci-Fi, Thriller"), ["Action", "Sci-Fi", "Thriller"]);
        assert.deepEqual(
            parseStringList('[{"id": 18, "name": "Drama"}, {"id": 878, "name": "Science Fiction"}]'),
            ["Drama", "Science Fiction"]
        );
    });

    it("builds combined rich text for embeddings", () => {
        const text = buildEmbeddingText({
            title: "Interstellar",
            genres: ["Adventure", "Science Fiction"],
            tagline: "Mankind was born on Earth.",
            keywords: ["wormhole", "space"],
            overview: "Astronauts travel through a wormhole.",
        });
        assert.match(text, /Title: Interstellar/);
        assert.match(text, /Genres: Adventure, Science Fiction/);
        assert.match(text, /Tagline: Mankind was born on Earth\./);
        assert.match(text, /Keywords: wormhole, space/);
        assert.match(text, /Description: Astronauts travel through a wormhole\./);
    });
});

describe("retrieval evaluation metrics", () => {
    it("computes Precision@K, Recall@K, MRR, and NDCG@K", () => {
        const predicted = ["The Martian", "Gravity", "Avatar", "Interstellar", "Dune"];
        const relevant = ["Gravity", "Interstellar"];

        assert.equal(precisionAtK(predicted, relevant, 5), 0.4);
        assert.equal(recallAtK(predicted, relevant, 5), 1.0);
        assert.equal(mrr(predicted, relevant), 0.5);
        assert.ok(ndcgAtK(predicted, relevant, 5) > 0.6 && ndcgAtK(predicted, relevant, 5) <= 1.0);
    });
});
