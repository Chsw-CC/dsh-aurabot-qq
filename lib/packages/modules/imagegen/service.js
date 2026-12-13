import { h } from "../../../src/core/module/public-api.js";
import { mimeOf } from "../../../src/core/message/media/inspect.js";
import { resolvePainting } from "./paintings.js";
export function installImageService(ctx, engine) {
    const generate = async (prompt, options = {}) => {
        if (!ctx.scope.isActive || !engine.enabled())
            throw Error('生图服务尚未就绪');
        if (!prompt?.trim())
            throw Error('需要画面描述');
        const { references, ...settings } = options;
        const result = await engine.generate(prompt.trim(), {
            ...settings,
            images: references?.map((image) => Buffer.from(image)),
        });
        if (!ctx.scope.isActive)
            throw Error('生图服务已卸载');
        return (Array.isArray(result) ? result : [result]).map((bytes) => {
            const type = mimeOf(bytes);
            if (!type?.startsWith('image/'))
                throw Error('生成结果缺少可用图片');
            return h.image('data:' + type + ';base64,' + bytes.toString('base64'));
        });
    };
    ctx.provide('generateImage', { generate });
    ctx.provide('paintings', { resolve: resolvePainting });
}
