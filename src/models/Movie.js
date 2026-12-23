export default class Movie {
    constructor(title = "", description = "", embedding = []) {
        this.title = title;
        this.description = description;
        this.embedding = embedding;
    }

    toJSON() {
        return {
            title: this.title,
            description: this.description,
        };
    }
}
