export default class MovieController {
    constructor(movieService, providerName, storageMode = "json") {
        this.movieService = movieService;
        this.providerName = providerName;
        this.storageMode = storageMode;
    }

    listMovies = async (_req, res, next) => {
        try {
            const movies = await this.movieService.getAllMovies();
            res.json({
                provider: this.providerName,
                storage: this.storageMode,
                count: this.movieService.movieCount,
                movies,
            });
        } catch (err) {
            next(err);
        }
    };

    search = async (req, res, next) => {
        try {
            const { q, limit, mode, genre, minRating, yearFrom } = req.query;
            const results = await this.movieService.search(q, limit, {
                mode,
                filters: { genre, minRating, yearFrom },
            });
            res.json({
                query: q,
                mode: mode === "vector" ? "vector" : "hybrid",
                provider: this.providerName,
                storage: this.storageMode,
                results,
            });
        } catch (err) {
            next(err);
        }
    };

    similarMovies = async (req, res, next) => {
        try {
            const { title, limit } = req.query;
            const results = await this.movieService.similarMovies(title, limit);
            res.json({
                title,
                provider: this.providerName,
                storage: this.storageMode,
                results,
            });
        } catch (err) {
            next(err);
        }
    };
}
