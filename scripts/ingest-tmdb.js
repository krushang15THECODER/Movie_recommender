import fs from "node:fs";
import { parse } from "csv-parse";
import config from "../src/config/env.js";
import { createPool } from "../src/db/postgres.js";
import { createEmbeddingProvider } from "../src/embeddings/EmbeddingProvider.js";
import PostgresMovieRepository from "../src/repositories/PostgresMovieRepository.js";
import { buildEmbeddingText, parseStringList, hasValidOverview } from "../src/utils/movieText.js";

function parseArgs(argv) {
    const args = {
        source: "csv",
        file: "",
        pages: 10,
        limit: 5000,
        minVotes: 50,
        language: "en",
        batchSize: 50,
        delayMs: 0,
        force: false,
    };

    for (const arg of argv.slice(2)) {
        const clean = arg.replace(/^--/, "");
        if (clean === "force") {
            args.force = true;
            continue;
        }
        const [rawKey, rawVal] = clean.split("=");
        if (!rawVal) continue;
        if (rawKey === "source") args.source = rawVal.toLowerCase();
        if (rawKey === "file") args.file = rawVal;
        if (rawKey === "pages") args.pages = Number(rawVal) || 10;
        if (rawKey === "limit") args.limit = Number(rawVal) || 5000;
        if (rawKey === "min-votes") args.minVotes = Number(rawVal) || 0;
        if (rawKey === "language") args.language = rawVal.toLowerCase();
        if (rawKey === "batch-size") args.batchSize = Number(rawVal) || 50;
        if (rawKey === "delay-ms") args.delayMs = Number(rawVal) || 0;
    }

    return args;
}

function normalizeDate(value) {
    if (!value) return null;
    const str = String(value).trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(str) ? str : null;
}

async function readTmdbCsv(filePath, { limit, minVotes, language }) {
    if (!filePath || !fs.existsSync(filePath)) {
        throw new Error(`CSV file not found: ${filePath || "(pass --file=path/to/tmdb.csv)"}`);
    }

    const movies = [];
    let skippedNoOverview = 0;

    const parser = fs.createReadStream(filePath).pipe(
        parse({
            columns: true,
            skip_empty_lines: true,
            relax_quotes: true,
            relax_column_count: true,
        })
    );

    for await (const row of parser) {
        const overview = row.overview || row.Overview || "";
        if (!hasValidOverview(overview)) {
            skippedNoOverview++;
            continue;
        }

        const lang = String(row.original_language || "").toLowerCase();
        if (language && language !== "all" && lang && lang !== language) {
            continue;
        }

        const voteCount = Number(row.vote_count) || 0;
        if (voteCount < minVotes) {
            continue;
        }

        const tmdbId = Number(row.id || row.tmdb_id);
        const title = String(row.title || row.original_title || "").trim();
        if (!tmdbId || !title) continue;

        const genres = parseStringList(row.genres);
        const keywords = parseStringList(row.keywords);
        const tagline = String(row.tagline || "").trim();

        movies.push({
            tmdb_id: tmdbId,
            title,
            overview: overview.trim(),
            genres,
            tagline,
            keywords,
            release_date: normalizeDate(row.release_date),
            vote_average: Number(row.vote_average) || 0,
            vote_count: voteCount,
            popularity: Number(row.popularity) || 0,
            poster_path: String(row.poster_path || "").trim(),
            embedding_text: buildEmbeddingText({ title, genres, tagline, keywords, overview }),
        });

        if (movies.length >= limit) {
            parser.destroy();
            break;
        }
    }

    console.log(`CSV scan complete: ${movies.length} valid movies kept, ${skippedNoOverview} skipped (no overview).`);
    return movies;
}

async function fetchTmdbJson(url) {
    const headers = { Accept: "application/json" };
    let fullUrl = url;

    if (config.tmdbBearerToken) {
        headers.Authorization = `Bearer ${config.tmdbBearerToken}`;
    } else if (config.tmdbApiKey) {
        const sep = url.includes("?") ? "&" : "?";
        fullUrl = `${url}${sep}api_key=${encodeURIComponent(config.tmdbApiKey)}`;
    } else {
        throw new Error("Set TMDB_BEARER_TOKEN or TMDB_API_KEY in .env to ingest from TMDB API.");
    }

    const res = await fetch(fullUrl, { headers });
    if (!res.ok) {
        throw new Error(`TMDB API error ${res.status}: ${await res.text()}`);
    }
    return res.json();
}

async function readTmdbApi({ pages, limit, minVotes, language }) {
    const genreRes = await fetchTmdbJson("https://api.themoviedb.org/3/genre/movie/list?language=en-US");
    const genreMap = new Map((genreRes.genres || []).map((g) => [g.id, g.name]));

    const movies = [];
    let skippedNoOverview = 0;

    for (let page = 1; page <= pages && movies.length < limit; page++) {
        const data = await fetchTmdbJson(
            `https://api.themoviedb.org/3/discover/movie?sort_by=popularity.desc&vote_count.gte=${minVotes}&language=${language}&page=${page}`
        );

        for (const item of data.results || []) {
            if (!hasValidOverview(item.overview)) {
                skippedNoOverview++;
                continue;
            }

            const genres = (item.genre_ids || []).map((id) => genreMap.get(id)).filter(Boolean);
            movies.push({
                tmdb_id: item.id,
                title: item.title,
                overview: item.overview.trim(),
                genres,
                tagline: "",
                keywords: [],
                release_date: normalizeDate(item.release_date),
                vote_average: item.vote_average || 0,
                vote_count: item.vote_count || 0,
                popularity: item.popularity || 0,
                poster_path: item.poster_path || "",
                embedding_text: buildEmbeddingText({
                    title: item.title,
                    genres,
                    overview: item.overview,
                }),
            });

            if (movies.length >= limit) break;
        }
    }

    console.log(`TMDB API fetch complete: ${movies.length} valid movies kept, ${skippedNoOverview} skipped (no overview).`);
    return movies;
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractRetryDelayMs(err) {
    const msg = String(err?.message || "");
    const match = msg.match(/retry in\s+([\d.]+)s/i) || msg.match(/"retryDelay":"(\d+)s"/i);
    if (match) {
        return Math.ceil(Number(match[1]) * 1000) + 2000;
    }
    return 62000;
}

async function embedBatchWithRetry(embeddingProvider, texts, maxRetries = 5) {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            return await embeddingProvider.embedBatch(texts);
        } catch (err) {
            const msg = String(err?.message || "");
            const isRateLimit = err?.status === 429 || msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED");
            if (!isRateLimit || attempt === maxRetries) {
                throw err;
            }
            const waitMs = extractRetryDelayMs(err);
            console.log(`Rate limit hit (429). Waiting ${Math.ceil(waitMs / 1000)}s before retrying...`);
            await sleep(waitMs);
        }
    }
}

async function main() {
    const args = parseArgs(process.argv);

    if (!config.databaseUrl) {
        throw new Error("DATABASE_URL must be set in .env before running ingestion.");
    }
    const noApiKeyNeeded = ["ollama", "huggingface", "hf"].includes(config.embeddingProvider);
    if (!noApiKeyNeeded && !config.geminiApiKey && !config.openaiApiKey) {
        throw new Error("Set EMBEDDING_PROVIDER=huggingface (or ollama), GEMINI_API_KEY, or OPENAI_API_KEY in .env.");
    }

    const movies = args.source === "api"
        ? await readTmdbApi(args)
        : await readTmdbCsv(args.file, args);

    if (movies.length === 0) {
        console.log("No movies matched the filters. Nothing to ingest.");
        return;
    }

    const embeddingProvider = createEmbeddingProvider(config);

    const pool = createPool(config.databaseUrl);
    const repo = new PostgresMovieRepository(pool);

    try {
        let pendingMovies = movies;
        if (!args.force) {
            const existingIds = await repo.getExistingTmdbIds();
            pendingMovies = movies.filter((m) => !existingIds.has(m.tmdb_id));
            const skippedExisting = movies.length - pendingMovies.length;
            if (skippedExisting > 0) {
                console.log(`Skipping ${skippedExisting} movies already stored in PostgreSQL.`);
            }
        }

        if (pendingMovies.length === 0) {
            console.log("All matched movies are already in PostgreSQL.");
            return;
        }

        let processed = 0;
        for (let i = 0; i < pendingMovies.length; i += args.batchSize) {
            const batch = pendingMovies.slice(i, i + args.batchSize);
            const texts = batch.map((m) => m.embedding_text);
            const vectors = await embedBatchWithRetry(embeddingProvider, texts);

            const enriched = batch.map((m, idx) => ({
                ...m,
                embedding: vectors[idx],
            }));

            await repo.upsertBatch(enriched);
            processed += batch.length;
            console.log(`Ingested ${processed}/${pendingMovies.length} movies...`);

            if (args.delayMs > 0 && i + args.batchSize < pendingMovies.length) {
                await sleep(args.delayMs);
            }
        }

        console.log(`Done! Total movies in PostgreSQL: ${await repo.count()}`);
    } finally {
        await pool.end();
    }
}

main().catch((err) => {
    console.error("Ingestion failed:", err.message);
    process.exit(1);
});
