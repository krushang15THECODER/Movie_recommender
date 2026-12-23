/**
 * Retrieval evaluation metrics for ranked movie recommendations.
 */

function normalizeTitle(title) {
    return String(title || "").trim().toLowerCase();
}

export function precisionAtK(predictedTitles, relevantTitles, k = 5) {
    if (k <= 0) return 0;
    const relevantSet = new Set(relevantTitles.map(normalizeTitle));
    const topK = predictedTitles.slice(0, k).map(normalizeTitle);
    const hits = topK.filter((t) => relevantSet.has(t)).length;
    return hits / k;
}

export function recallAtK(predictedTitles, relevantTitles, k = 5) {
    const relevantSet = new Set(relevantTitles.map(normalizeTitle));
    if (relevantSet.size === 0) return 0;
    const topK = predictedTitles.slice(0, k).map(normalizeTitle);
    const hits = topK.filter((t) => relevantSet.has(t)).length;
    return hits / relevantSet.size;
}

export function mrr(predictedTitles, relevantTitles) {
    const relevantSet = new Set(relevantTitles.map(normalizeTitle));
    for (let i = 0; i < predictedTitles.length; i++) {
        if (relevantSet.has(normalizeTitle(predictedTitles[i]))) {
            return 1 / (i + 1);
        }
    }
    return 0;
}

export function ndcgAtK(predictedTitles, relevantTitles, k = 5) {
    const relevantSet = new Set(relevantTitles.map(normalizeTitle));
    if (relevantSet.size === 0 || k <= 0) return 0;

    const topK = predictedTitles.slice(0, k).map(normalizeTitle);
    let dcg = 0;
    for (let i = 0; i < topK.length; i++) {
        if (relevantSet.has(topK[i])) {
            dcg += 1 / Math.log2(i + 2);
        }
    }

    const idealCount = Math.min(k, relevantSet.size);
    let idcg = 0;
    for (let i = 0; i < idealCount; i++) {
        idcg += 1 / Math.log2(i + 2);
    }

    return idcg === 0 ? 0 : dcg / idcg;
}
