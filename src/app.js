import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import MovieController from "./controllers/MovieController.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default function createApp(movieService, providerName, storageMode = "json") {
    const app = express();
    const controller = new MovieController(movieService, providerName, storageMode);

    app.use(express.json());
    app.use(express.static(path.join(__dirname, "..", "public")));

    app.get("/api/health", (_req, res) => {
        res.json({
            status: "ok",
            provider: providerName,
            storage: storageMode,
            moviesLoaded: movieService.movieCount,
        });
    });

    app.get("/api/movies", controller.listMovies);
    app.get("/api/movies/search", controller.search);
    app.get("/api/movies/similar", controller.similarMovies);

    app.use((err, _req, res, _next) => {
        const status = err.statusCode || 500;
        res.status(status).json({
            error: err.message || "Internal server error",
        });
    });

    return app;
}
