import { providerFetch } from "../../../src/core/llm/usage/proxy.js";
import { lstatSync, readFileSync } from 'node:fs';
import { fetchImage } from "../../../src/core/net/index.js";
import { paintingPath } from "./paintings.js";
import { mimeOf } from "../../../src/core/message/media/inspect.js";
import { drawFormat, gifError, gifSizeFor, gifFrameCount, GIF_FIELDS } from "./format.js";
import { imageToolBlock } from "../../../src/core/message/media/img.js";
import { canSeeImages } from "../../../src/core/llm/index.js";
import { imageSizeFor, normalizeRequestedSize } from "./shape.js";
export { imageToolBlock };
function fill(tpl, vars) {
    return String(tpl ?? '').replace(/\{(\w+)\}/g, (m, k) => vars[k] === undefined || vars[k] === null ? m : String(vars[k]));
}
function dimsOf(size) {
    const m = /^(\d+)\s*[x×*]\s*(\d+)$/i.exec(String(size || ''));
    return m ? { width: m[1], height: m[2] } : { width: '', height: '' };
}
function dotted(obj, path) {
    let cur = obj;
    for (const k of String(path || '')
        .split('.')
        .map((s) => s.trim())
        .filter(Boolean)) {
        if (cur === null || cur === undefined)
            return null;
        cur = cur[k];
    }
    return cur ?? null;
}
function findImage(obj, depth = 0) {
    if (depth > 6 || obj === null || obj === undefined)
        return null;
    if (typeof obj === 'string') {
        if (/^data:image\//i.test(obj))
            return obj;
        if (/^https?:\/\//i.test(obj) && /\.(png|jpe?g|webp|gif|bmp)(\?|$)/i.test(obj))
            return obj;
        return null;
    }
    if (Array.isArray(obj)) {
        for (const it of obj) {
            const r = findImage(it, depth + 1);
            if (r)
                return r;
        }
        return null;
    }
    if (typeof obj === 'object') {
        for (const k of [
            'url',
            'image',
            'imageUrl',
            'image_url',
            'output',
            'data',
            'images',
            'result',
        ]) {
            if (k in obj) {
                const r = findImage(obj[k], depth + 1);
                if (r)
                    return r;
            }
        }
        for (const v of Object.values(obj)) {
            const r = findImage(v, depth + 1);
            if (r)
                return r;
        }
    }
    return null;
}
export async function resolveDrawImage(image, { hub, chat }) {
    if (image === undefined || image === null || image === '')
        return null;
    if (typeof image !== 'string')
        throw new Error('参考图只接受 msg 图片编号、last、quote 或画作文件名');
    const ref = image.trim();
    let buf;
    if (/^(last|最近|最近一张|最近发的图|对方最近发的图)$/i.test(ref)) {
        buf = await hub.referenceImage(chat, 'last');
    }
    else if (/^msg:-?[1-9]\d*:[1-9]\d*$/.test(ref)) {
        buf = await hub.referenceImage(chat, ref);
    }
    else if (/^(quote|引用|引用消息里的图)$/i.test(ref)) {
        buf = await hub.referenceImage(chat, 'quote');
    }
    else {
        if (!ref || /[\\/:\0]/.test(ref))
            throw new Error('参考图只接受 msg 图片编号、last、quote 或画作文件名，不接受路径或网址');
        const path = paintingPath(ref);
        if (!path || !lstatSync(path).isFile())
            throw new Error('找不到这张画作，请使用图库里的文件名');
        buf = readFileSync(path);
    }
    if (!Buffer.isBuffer(buf) || !String(mimeOf(buf)).startsWith('image/'))
        throw new Error('参考图不是可用的图片');
    return buf;
}
export async function fetchOpenAIModels({ baseUrl, apiKey, fetchImpl, timeoutMs = 20000, } = {}) {
    const base = String(baseUrl || '')
        .trim()
        .replace(/\/+$/, '');
    if (!base)
        throw new Error('请先填服务地址（一般以 /v1 结尾）');
    if (!/^https?:\/\//i.test(base))
        throw new Error('服务地址要以 http:// 或 https:// 开头');
    const doFetch = fetchImpl || ((...args) => globalThis.fetch(...args));
    let r;
    try {
        r = await doFetch(`${base}/models`, {
            method: 'GET',
            headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
            signal: AbortSignal.timeout(timeoutMs),
        });
    }
    catch (error) {
        const detail = error?.name === 'TimeoutError'
            ? '连接超时'
            : error?.cause?.code || error?.message || '连接失败';
        throw new Error(`连接不上服务地址：${detail}`);
    }
    const raw = await r.text().catch(() => '');
    let j = null;
    try {
        j = JSON.parse(raw);
    }
    catch { }
    if (!r.ok) {
        if (r.status === 401 || r.status === 403)
            throw new Error(`API Key 没填或不对（HTTP ${r.status}）`);
        if (r.status === 404)
            throw new Error('这个地址没有 /models 接口（HTTP 404），确认服务地址一般以 /v1 结尾');
        const reason = j?.error?.message || j?.message;
        throw new Error(`获取模型列表失败：HTTP ${r.status}${reason ? '：' + String(reason).slice(0, 200) : ''}`);
    }
    const items = Array.isArray(j)
        ? j
        : Array.isArray(j?.data)
            ? j.data
            : Array.isArray(j?.models)
                ? j.models
                : null;
    if (!items)
        throw new Error('接口返回的不是模型列表');
    const models = [
        ...new Set(items
            .map((it) => (typeof it === 'string' ? it : it?.id || it?.model || it?.name))
            .map((s) => String(s || '').trim())
            .filter(Boolean)),
    ];
    if (!models.length)
        throw new Error('接口没有返回任何模型');
    return models;
}
const UNSUPPORTED_REFERENCE = '这个生图服务不支持参考图';
export const isUnsupportedReference = (error) => error?.message === UNSUPPORTED_REFERENCE;
function customFields(cp) {
    const method = String(cp.method || 'GET').toUpperCase() === 'GET' ? 'GET' : 'POST';
    const params = (Array.isArray(cp.params) ? cp.params : [])
        .map((p) => ({ key: String(p && p.key != null ? p.key : '').trim(), value: p ? p.value : '' }))
        .filter((p) => p.key);
    return { method, params };
}
function customSupportsReference(cp, placeholder = '{image}') {
    const { method, params } = customFields(cp);
    const sentParams = method === 'POST'
        ? Object.values(Object.fromEntries(params.map((p) => [p.key, p.value])))
        : params.map((p) => p.value);
    return [String(cp.url || '').split('#')[0], ...sentParams].some((v) => String(v || '').includes(placeholder));
}
export const isSingleReferenceOnly = (error) => error?.code === 'SINGLE_REFERENCE_ONLY';
function serviceError(status, message, image) {
    if (image && [400, 422].includes(status)) {
        const match = message.match(/(?:at most|max(?:imum)?(?: of)?|up to|only|最多|只支持|仅支持)\s*([1-8])\s*(?:(?:input|reference)\s*)?(?:images?|张)/i);
        const single = /(?:only (?:one|a single) (?:input )?image|(?:multiple images|image array|image\[\]).*(?:not support|unsupported)|(?:not support|unsupported).*multiple images|(?:最多|只支持|仅支持).*一张)/i.test(message);
        const limit = match ? Number(match[1]) : single ? 1 : 0;
        if (limit)
            return Object.assign(new Error(`这个生图服务最多支持 ${limit} 张参考图`), {
                code: limit === 1 ? 'SINGLE_REFERENCE_ONLY' : 'REFERENCE_LIMIT',
                referenceLimit: limit,
            });
    }
    const unsupported = [404, 405, 415, 501].includes(status) ||
        ([400, 422].includes(status) &&
            /(?:(?:unsupported|not support|does not support|not available|unknown|unrecognized).*(?:image|edit|model)|(?:image|edit|model).*(?:unsupported|not support|does not support|not available)|不支持.*(?:图|编辑|模型)|(?:图|编辑|模型).*不支持)/i.test(message));
    const error = new Error(image && unsupported ? UNSUPPORTED_REFERENCE : message);
    error.imageRequestFailed = true;
    error.imageStatus = status;
    return error;
}
export function customRequest(imageGen, prompt, image, images = image ? [image] : []) {
    const cp = imageGen.custom || {};
    const { method, params } = customFields(cp);
    const { width, height } = dimsOf(imageGen.size);
    const raw = {
        prompt,
        model: imageGen.model || '',
        size: imageGen.size || '',
        width,
        height,
        image: image ? image.toString('base64') : '',
        images: JSON.stringify(images.map((buf) => buf.toString('base64'))),
    };
    const enc = {
        ...raw,
        prompt: encodeURIComponent(prompt),
        image: encodeURIComponent(raw.image),
        images: encodeURIComponent(raw.images),
    };
    if (images.length && !customSupportsReference(cp) && !customSupportsReference(cp, '{images}'))
        throw serviceError(415, UNSUPPORTED_REFERENCE, image);
    if (images.length > 1 && !customSupportsReference(cp, '{images}'))
        throw Object.assign(new Error('这个生图服务仅支持单张参考图'), {
            code: 'SINGLE_REFERENCE_ONLY',
        });
    let url = fill(cp.url, enc);
    if (method === 'GET' && params.length) {
        const q = params
            .map((p) => `${encodeURIComponent(p.key)}=${encodeURIComponent(fill(p.value, raw))}`)
            .join('&');
        const hashAt = url.indexOf('#');
        const base = hashAt < 0 ? url : url.slice(0, hashAt);
        const fragment = hashAt < 0 ? '' : url.slice(hashAt);
        url = base + (base.includes('?') ? '&' : '?') + q + fragment;
    }
    const headers = {};
    if (imageGen.apiKey)
        headers.authorization = `Bearer ${imageGen.apiKey}`;
    let body;
    if (method === 'POST') {
        const obj = {};
        for (const p of params)
            obj[p.key] =
                cp.bodyType !== 'form' && p.value === '{images}'
                    ? images.map((buf) => buf.toString('base64'))
                    : fill(p.value, raw);
        if (cp.bodyType === 'form') {
            headers['content-type'] = 'application/x-www-form-urlencoded';
            body = new URLSearchParams(obj).toString();
        }
        else {
            headers['content-type'] = 'application/json';
            body = JSON.stringify(obj);
        }
    }
    return { url, method, headers, body };
}
const imageDataUrlPrefix = /^\s*data:image\/[^;,\s]+;base64,/i;
async function valueToBuffer(v) {
    if (typeof v !== 'string' || !v)
        throw new Error('生图接口没有返回图片');
    if (imageDataUrlPrefix.test(v))
        return Buffer.from(v.replace(imageDataUrlPrefix, ''), 'base64');
    if (/^https?:\/\//i.test(v))
        return fetchImage(v, { maxBytes: 20 * 1024 * 1024, allowLocal: false, timeoutMs: 120000 });
    throw new Error('生图接口返回的既不是图片地址也不是图片');
}
export function createImageGen({ getConfig, log, local, dsh, fetchImpl, upstream, }) {
    const fetch = fetchImpl || ((...args) => globalThis.fetch(...args));
    async function generate(prompt, { format, shape, image, images, size, count, onRetry } = {}) {
        const cfg = getConfig();
        const config = cfg.imageGen;
        const gif = drawFormat(format) === 'gif';
        const many = Math.max(1, Math.min(10, Math.round(Number(count ?? 1) || 1)));
        if (gif && !config.allowGif)
            throw gifError('GIF 动图还没开启，请主人在生图设置中打开「允许按需生成 GIF」');
        if (gif && (config.provider !== 'openai' || local?.active('image') || upstream?.ready?.()))
            throw gifError('当前生图接法暂不支持按需 GIF，请使用支持 GIF 的 OpenAI 格式接口');
        if (many > 1)
            throw new Error('当前生图接口每次生成一张图片');
        const requestedSize = size == null || size === '' ? '' : normalizeRequestedSize(size);
        if (size != null && size !== '' && !requestedSize)
            throw new Error('图片尺寸格式不对，应为 1024x1024 或 2048x2048 这类格式');
        const c = { ...config, size: requestedSize || imageSizeFor(shape, config) };
        c.gif = gif;
        if (gif && !requestedSize)
            c.size = gifSizeFor(shape, config);
        const refs = images ?? (image ? [image] : []);
        const refLimit = 8;
        if (!Array.isArray(refs) ||
            refs.length > refLimit ||
            refs.some((buf) => !Buffer.isBuffer(buf) || !String(mimeOf(buf)).startsWith('image/')))
            throw new Error(`参考图须为最多 ${refLimit} 张可用图片`);
        if (image != null && (!Buffer.isBuffer(image) || !String(mimeOf(image)).startsWith('image/')))
            throw new Error('参考图不是可用的图片');
        image = refs[0] || null;
        if (image && c.img2img === false)
            throw new Error('参考图功能已关闭');
        if (!local?.active('image') && upstream && !image && !gif) {
            const full = [c.stylePrompt, prompt].filter(Boolean).join('，');
            const handled = await upstream(full, { shape, size: c.size });
            if (handled != null) {
                if (!Buffer.isBuffer(handled) || !handled.length)
                    throw new Error('生图接口没有返回图片');
                if (!String(mimeOf(handled)).startsWith('image/'))
                    throw new Error('生图接口返回的不是图片');
                log.info(`画好了一张图（${Math.round(handled.length / 1024)}KB，外部生图模块）：${prompt.slice(0, 40)}`);
                return handled;
            }
        }
        if (local?.active('image')) {
            const { toImageBuffer } = await import("../../../src/local/index.js");
            const t = Date.now();
            const buf = await toImageBuffer(await local.call('image', {
                prompt: [c.stylePrompt, prompt].filter(Boolean).join('，'),
                size: c.size,
                ...(refs.length > 1
                    ? { images: refs.map((buf) => buf.toString('base64')) }
                    : image
                        ? { image: image.toString('base64') }
                        : {}),
            }));
            log.info(`本地画好了一张图（${Math.round(buf.length / 1024)}KB，${Math.round((Date.now() - t) / 1000)}s）：${prompt.slice(0, 40)}`);
            return buf;
        }
        if (!c.enabled)
            throw new Error('生图还没开启');
        const full = [c.stylePrompt, prompt].filter(Boolean).join('，');
        const t = Date.now();
        let buf;
        try {
            if (!['custom', 'openai'].includes(c.provider))
                throw new Error('请在生图设置中选择 OpenAI 格式或自定义接口');
            buf =
                c.provider === 'custom'
                    ? await viaCustom(c, full, image, refs)
                    : await viaOpenAI(c, full, image, refs);
        }
        catch (error) {
            if (gif || many > 1 || !c.fallbackEnabled || !error.imageRequestFailed)
                throw error;
            let last = error;
            for (const endpoint of c.fallbacks || []) {
                if (endpoint.provider !== 'openai' || !endpoint.model || !endpoint.baseUrl)
                    continue;
                if (onRetry)
                    await onRetry({ error: last });
                try {
                    buf = await viaOpenAI({ ...c, ...endpoint }, full, image, refs);
                    break;
                }
                catch (next) {
                    last = next;
                    if (!next.imageRequestFailed)
                        throw next;
                }
            }
            if (!buf)
                throw last;
        }
        if (gif && gifFrameCount(buf) < 2) {
            const kind = {
                'image/png': 'PNG 静态图',
                'image/jpeg': 'JPEG 静态图',
                'image/webp': 'WebP 图片',
                'image/gif': '单帧或损坏的 GIF',
            }[mimeOf(buf)] || '无法识别的内容';
            throw gifError(`接口没有返回有效的多帧 GIF 动图，实际返回${kind}；已停止发送，请检查接口或模型的 GIF 支持`);
        }
        if (!buf || !buf.length)
            throw new Error('生图接口没有返回图片');
        if (!String(mimeOf(buf)).startsWith('image/'))
            throw new Error('生图接口返回的不是图片');
        log.info(`画好了一张图（${Math.round(buf.length / 1024)}KB，${Math.round((Date.now() - t) / 1000)}s）：${prompt.slice(0, 40)}`);
        return buf;
    }
    async function viaOpenAI(c, prompt, image, refs) {
        const base = String(c.baseUrl || '').replace(/\/+$/, '');
        if (!base || !c.model)
            throw new Error('还没填生图服务地址或模型');
        const headers = image ? {} : { 'content-type': 'application/json' };
        if (c.apiKey)
            headers.authorization = `Bearer ${c.apiKey}`;
        const hasFallback = Boolean(c.fallbackEnabled && Array.isArray(c.fallbacks) && c.fallbacks.length);
        const body = {
            model: c.model,
            prompt,
            size: c.size,
            n: 1,
            ...(c.gif ? GIF_FIELDS : { response_format: 'b64_json', image_size: c.size }),
        };
        let requestBody;
        if (image) {
            requestBody = new FormData();
            refs.forEach((buf, index) => requestBody.append(refs.length > 1 ? 'image[]' : 'image', new Blob([buf], { type: mimeOf(buf) }), `reference-${index + 1}.` + mimeOf(buf).split('/')[1]));
            for (const [key, value] of Object.entries({
                prompt,
                model: c.model,
                size: c.size,
                ...(c.gif ? GIF_FIELDS : {}),
            }))
                requestBody.append(key, value);
        }
        let r, j;
        let retries = 0;
        for (;;) {
            try {
                r = await providerFetch({ module: '生图', provider: 'openai', model: c.model }, fetch)(`${base}/images/${image ? 'edits' : 'generations'}`, {
                    method: 'POST',
                    headers,
                    body: requestBody || JSON.stringify(body),
                    signal: AbortSignal.timeout(180000),
                });
            }
            catch (error) {
                error.imageRequestFailed = true;
                error.imageNetworkFailure = true;
                throw error;
            }
            j = await r.json().catch(() => ({}));
            if (r.ok)
                break;
            const message = j?.error?.message || j?.message || `HTTP ${r.status}`;
            const bad = !image &&
                r.status === 400 &&
                ['response_format', 'image_size'].find((k) => k in body && message.includes(k));
            if (bad) {
                delete body[bad];
                continue;
            }
            if (!c.gif && !hasFallback && r.status >= 500 && r.status <= 504 && retries < 2) {
                retries += 1;
                const wait = retries === 1 ? 1000 : 3000;
                log.warn?.(`生图接口 HTTP ${r.status}，${wait / 1000}s 后重试（第 ${retries}/2 次）`);
                await new Promise((resolve) => setTimeout(resolve, wait));
                continue;
            }
            throw serviceError(r.status, message, image);
        }
        const item = (j.data || j.images || [])[0] || {};
        let buf;
        if (item.b64_json)
            buf = Buffer.from(item.b64_json.replace(imageDataUrlPrefix, ''), 'base64');
        else if (item.url)
            buf = await fetchImage(item.url, {
                maxBytes: 20 * 1024 * 1024,
                allowLocal: false,
                timeoutMs: 120000,
            });
        else
            throw new Error('生图服务没有返回图片');
        return buf;
    }
    async function viaCustom(c, prompt, image, refs) {
        const cp = c.custom || {};
        if (!cp.url)
            throw new Error('还没填自定义生图接口地址');
        const req = customRequest(c, prompt, image, refs);
        log.info(`生图请求：${req.method} ${image ? '（含参考图）' : req.url.slice(0, 160)}`);
        let r;
        try {
            r = await providerFetch({ module: '生图', provider: 'custom', model: c.model }, fetch)(req.url, {
                method: req.method,
                headers: req.headers,
                body: req.body,
                signal: AbortSignal.timeout(180000),
            });
        }
        catch (error) {
            error.imageRequestFailed = true;
            error.imageNetworkFailure = true;
            throw error;
        }
        const type = String(r.headers.get('content-type') || '');
        if (type.startsWith('image/')) {
            if (!r.ok)
                throw serviceError(r.status, `HTTP ${r.status}`, image);
            return Buffer.from(await r.arrayBuffer());
        }
        const j = await r.json().catch(() => null);
        if (!r.ok)
            throw serviceError(r.status, (j && (j.error?.message || j.message)) || `HTTP ${r.status}`, image);
        if (!j)
            throw new Error('生图接口没有返回图片');
        const v = (cp.responsePath ? dotted(j, cp.responsePath) : null) || findImage(j);
        if (!v)
            throw new Error('生图接口没有返回图片地址');
        return valueToBuffer(v);
    }
    const enabled = () => {
        if (local?.active('image'))
            return true;
        try {
            if (upstream && upstream.ready && upstream.ready())
                return true;
        }
        catch { }
        const cfg = getConfig();
        const c = cfg.imageGen;
        if (!c.enabled)
            return false;
        if (!['openai', 'custom'].includes(c.provider))
            return false;
        return c.provider === 'custom'
            ? Boolean(c.custom && c.custom.url)
            : Boolean(c.baseUrl && c.model);
    };
    const notReadyReason = () => {
        if (local?.active('image'))
            return '';
        try {
            if (upstream && upstream.ready && upstream.ready())
                return '';
        }
        catch { }
        const cfg = getConfig();
        const c = cfg.imageGen;
        if (!c.enabled)
            return '生图还没开启：面板「生图」页右上角开关打开并保存';
        if (!['openai', 'custom'].includes(c.provider))
            return '请在生图设置中选择 OpenAI 格式或自定义接口';
        if (c.provider === 'custom')
            return c.custom && c.custom.url ? '' : '自定义生图接口地址还没填（面板「生图」页）';
        return c.baseUrl && c.model ? '' : '还没填生图服务地址或模型（面板「生图」页）';
    };
    const canSee = async () => Boolean(dsh && (await canSeeImages(dsh, getConfig())) === true);
    const toolImage = async (buf) => dsh ? imageToolBlock(dsh, buf, { ffmpegPath: getConfig().local?.ffmpegPath, log }) : null;
    async function referenceLimit() {
        const c = getConfig().imageGen;
        if (c.img2img === false)
            return 0;
        if (local?.active('image')) {
            if (typeof local.referenceLimit === 'function')
                return local.referenceLimit();
            return typeof local.supportsImage === 'function' && (await local.supportsImage()) === true
                ? 1
                : 0;
        }
        if (!c.enabled)
            return 0;
        if (!['openai', 'custom'].includes(c.provider))
            return 0;
        if (c.provider === 'custom')
            return customSupportsReference(c.custom || {}, '{images}')
                ? 8
                : customSupportsReference(c.custom || {})
                    ? 1
                    : 0;
        if (!c.baseUrl || !c.model)
            return 0;
        if (/^dall-e-3$/i.test(c.model || ''))
            return 0;
        if (/^dall-e-2$/i.test(c.model || ''))
            return 1;
        return 8;
    }
    const supportsReference = async () => (await referenceLimit()) > 0;
    return { generate, canSee, toolImage, enabled, notReadyReason, supportsReference, referenceLimit };
}
export function drawToolMessage({ visual = false, seeOwn = true, delivery = 'sent', } = {}) {
    const result = delivery === 'simulated'
        ? '画好了。当前为模拟发送，图片未实际发送'
        : delivery === 'queued'
            ? '画好了，图片已加入待发送队列'
            : '画好发出去了';
    if (!visual)
        return result + '，但这次没能把图片交给你看；别描述画面里有什么';
    if (!seeOwn)
        return result + '。这次没把图给你看，别描述画面里有什么';
    return result;
}
export function drawResultBlocks(_args, value) {
    const text = value && value.ok === false
        ? '✗ ' + (value.message || '没成功')
        : (value && value.message) || '✓';
    const blocks = [{ type: 'text', text }];
    const img = value && value.image;
    if (img && img.attachment)
        blocks.push({ ...img, type: 'image' });
    return blocks;
}
