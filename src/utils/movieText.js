/**
 * Builds the combined text representation used to generate rich movie embeddings.
 */
export function buildEmbeddingText({ title, genres = [], tagline = "", keywords = [], overview }) {
    const parts = [`Title: ${String(title || "").trim()}`];

    if (Array.isArray(genres) && genres.length > 0) {
        parts.push(`Genres: ${genres.join(", ")}`);
    }
    if (tagline && String(tagline).trim() !== "") {
        parts.push(`Tagline: ${String(tagline).trim()}`);
    }
    if (Array.isArray(keywords) && keywords.length > 0) {
        parts.push(`Keywords: ${keywords.join(", ")}`);
    }

    parts.push(`Description: ${String(overview || "").trim()}`);
    return parts.join("\n");
}

/**
 * Normalizes a comma-separated string or TMDB JSON array (e.g. '[{"name":"Action"}]')
 * into a clean array of strings.
 */
export function parseStringList(value) {
    if (!value) return [];
    if (Array.isArray(value)) {
        return value
            .map((item) => (typeof item === "string" ? item : item?.name))
            .map((s) => String(s || "").trim())
            .filter(Boolean);
    }

    const raw = String(value).trim();
    if (!raw) return [];

    if (raw.startsWith("[")) {
        try {
            const parsed = JSON.parse(raw.replace(/'/g, '"'));
            if (Array.isArray(parsed)) {
                return parsed
                    .map((item) => (typeof item === "string" ? item : item?.name))
                    .map((s) => String(s || "").trim())
                    .filter(Boolean);
            }
        } catch {
            // Fall through to comma-separated parsing
        }
    }

    return raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
}

/**
 * Validates that a movie has a usable overview/description for vectorization.
 */
export function hasValidOverview(overview, minLength = 20) {
    return typeof overview === "string" && overview.trim().length >= minLength;
}
