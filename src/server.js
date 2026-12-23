import config from "./config/env.js";
import { createEmbeddingProvider } from "./embeddings/EmbeddingProvider.js";
import { createPool } from "./db/postgres.js";
import PostgresMovieRepository from "./repositories/PostgresMovieRepository.js";
import { MovieService } from "./services/MovieService.js";
import createApp from "./app.js";

async function startServer() {
    const embeddingModel = createEmbeddingProvider(config);

    let repository = null;
    let storageMode = "json";

    if (config.databaseUrl) {
        const pool = createPool(config.databaseUrl);
        repository = new PostgresMovieRepository(pool);
        storageMode = "postgres+pgvector";
    }

    const movieService = new MovieService({
        embeddingModel,
        dataPath: config.dataPath,
        cachePath: config.cachePath,
        repository,
    });

    const count = await movieService.initializeMovies();
    console.log(`Loaded ${count} movies (storage: ${storageMode}, embedding: ${embeddingModel.name})`);

    const app = createApp(movieService, embeddingModel.name, storageMode);
    app.listen(config.port, () => {
        console.log(`Server running at http://localhost:${config.port}`);
    });
}

startServer().catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
});
