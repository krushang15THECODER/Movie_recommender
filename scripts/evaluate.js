import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import config from "../src/config/env.js";
import { createEmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import { createPool } from "../src/db/postgres.js";
import PostgresMovieRepository from "../src/repositories/PostgresMovieRepository.js";
import { MovieService } from "../src/services/MovieService.js";
import { precisionAtK, recallAtK, mrr, ndcgAtK } from "../src/utils/metrics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENCHMARK_PATH = path.resolve(__dirname, "../data/benchmark.json");

async function evaluateMode(service, benchmark, mode, k = 5) {
    let sumP = 0;
    let sumR = 0;
    let sumMrr = 0;
    let sumNdcg = 0;
    let sumMs = 0;

    for (const item of benchmark) {
        const t0 = performance.now();
        const results = await service.search(item.query, k, { mode });
        const elapsed = performance.now() - t0;

        const predicted = results.map((r) => r.title);
        sumP += precisionAtK(predicted, item.relevant_movies, k);
        sumR += recallAtK(predicted, item.relevant_movies, k);
        sumMrr += mrr(predicted, item.relevant_movies);
        sumNdcg += ndcgAtK(predicted, item.relevant_movies, k);
        sumMs += elapsed;
    }

    const n = benchmark.length;
    return {
        mode,
        queries: n,
        [`Precision@${k}`]: Number((sumP / n).toFixed(4)),
        [`Recall@${k}`]: Number((sumR / n).toFixed(4)),
        MRR: Number((sumMrr / n).toFixed(4)),
        [`NDCG@${k}`]: Number((sumNdcg / n).toFixed(4)),
        "Avg Latency (ms)": Number((sumMs / n).toFixed(1)),
    };
}

async function main() {
    const benchmark = JSON.parse(fs.readFileSync(BENCHMARK_PATH, "utf8"));
    const embeddingModel = createEmbeddingProvider(config);

    let pool = null;
    let repository = null;

    if (config.databaseUrl) {
        pool = createPool(config.databaseUrl);
        repository = new PostgresMovieRepository(pool);
    }

    const service = new MovieService({
        embeddingModel,
        dataPath: config.dataPath,
        cachePath: config.cachePath,
        repository,
    });

    try {
        const count = await service.initializeMovies();
        console.log(`\nEvaluating ${benchmark.length} benchmark queries across ${count} movies (provider: ${embeddingModel.name})...\n`);

        const vectorReport = await evaluateMode(service, benchmark, "vector", 5);
        const hybridReport = await evaluateMode(service, benchmark, "hybrid", 5);

        console.table([vectorReport, hybridReport]);
    } finally {
        if (pool) await pool.end();
    }
}

main().catch((err) => {
    console.error("Evaluation failed:", err);
    process.exit(1);
});
