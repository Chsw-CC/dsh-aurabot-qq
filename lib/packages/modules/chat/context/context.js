import { replyMessageFrames } from "../../../../src/chat/reply/format/messages.js";
import { AsyncLocalStorage } from 'node:async_hooks';
import { extractMarkedReply } from "../../../../src/chat/reply/context/reply-marker.js";
export { WORKSPACE_DIR, WORKSPACE_TITLE, TOOL_WORKSPACE_DIR, TOOL_WORKSPACE_TITLE, workspaceDirOf, toolWorkspaceDirOf, allWorkspaceDirsOf, } from "../../../../src/core/config/workspace.js";
export const MODEL_IMAGE_BYTES = 8 * 1024 * 1024;
export const QUOTE_FORWARD_MAX_CHARS = 1200;
export const SOURCE_KIND = 'aurabot';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sessionKey = (id) => {
    const s = String(id ?? '');
    return s.startsWith('session-') ? s.slice(8) : s;
};
export const captureStore = new AsyncLocalStorage();
export const activeCapture = () => {
    const cap = captureStore.getStore();
    return cap && !cap.closed ? cap : null;
};
export const simulationStore = new AsyncLocalStorage();
export const failStore = new AsyncLocalStorage();
export function assistantReplyText(message, requireMarker = false) {
    if (!Array.isArray(message?.content))
        return '';
    const text = message.content
        .filter((b) => b?.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('\n');
    return replyMessageFrames(requireMarker ? extractMarkedReply(text).text : text);
}
export { reallySent } from "../../../../src/core/message/receipt.js";
export function chatImageRefs(segs, cap = 4) {
    const out = [];
    for (const s of Array.isArray(segs) ? segs : []) {
        if (s?.type !== 'image')
            continue;
        const d = s.data ?? {};
        let appid = '';
        let fileid = '';
        try {
            const u = new URL(String(d.url ?? ''));
            appid = u.searchParams.get('appid') ?? '';
            fileid = u.searchParams.get('fileid') ?? '';
        }
        catch (error) { }
        if (!appid || !fileid)
            continue;
        out.push({ appid, fileid, ...(d.file ? { file: String(d.file).slice(0, 80) } : {}) });
        if (out.length >= cap)
            break;
    }
    return out;
}
