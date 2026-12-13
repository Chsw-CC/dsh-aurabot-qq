import { dataDir } from "../../../../src/core/store/index.js";
import { createRecentMedia } from "./recent.js";
import { createImageNotes } from "./image-notes.js";
import { createStickerStash } from "../format/sticker.js";
function openMedia(selfId, log, base) {
    const path = (name) => /^[\w.-]+$/.test(selfId) ? dataDir(...base, selfId, name) : undefined;
    const lifetime = new AbortController();
    const images = createRecentMedia({ file: path('recent-media.json'), log });
    const stickers = createStickerStash(path('sticker-stash.json'));
    const files = new Map();
    const quotes = new Map();
    return {
        selfId,
        images,
        imageNotes: createImageNotes(path('image-notes.json')),
        stickers,
        files,
        quotes,
        signal: lifetime.signal,
        clear(chatId) {
            images.clear(chatId);
            stickers.clear(chatId);
            files.delete(chatId);
            for (const key of quotes.keys())
                if (key.startsWith(chatId + '|'))
                    quotes.delete(key);
        },
        dispose() {
            lifetime.abort();
            images.dispose();
            stickers.dispose();
            files.clear();
            quotes.clear();
        },
    };
}
export function createMediaScope(account, log, base = ['primary-media']) {
    let media;
    let active = true;
    function reset() {
        media?.dispose();
        media = undefined;
    }
    return {
        current() {
            const id = active ? account() : null;
            if (media && media.selfId !== id)
                reset();
            if (id === null)
                return undefined;
            return (media ??= openMedia(id, log, base));
        },
        reset,
        dispose() {
            active = false;
            reset();
        },
    };
}
