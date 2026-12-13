import { fetchImage } from "../../net/index.js";
export function faceService(platform, botId) {
    return 'face-table/' + JSON.stringify([platform, botId]);
}
export function stickerService(platform, botId) {
    return 'sticker-source/' + JSON.stringify([platform, botId]);
}
export function readSticker(el, maxBytes, source, options) {
    if (source?.read)
        return source.read(el, maxBytes, options);
    const url = String(el.attrs.url || el.attrs.src || '').replace(/^data:image\/[\w.+-]+;base64,/i, 'base64://');
    return fetchImage(url, { maxBytes, allowLocal: false, allowLanFile: false, timeoutMs: 5000 });
}
