import { normalize } from "./element.js";
export class MessageEncoder {
    async send(content) {
        await this.prepare();
        await this.render(normalize(content));
        return this.flush();
    }
    prepare() { }
    async render(elements) {
        for (const element of elements)
            await this.visit(element);
    }
}
