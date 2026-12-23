export default class MovieMatch {
    constructor(title = "", description = "", match = 0.0) {
        this.title = title;
        this.description = description;
        this.match = match;
    }

    toJSON() {
        return {
            title: this.title,
            description: this.description,
            similarity: Number(this.match.toFixed(4)),
        };
    }
}
