import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir } from "../../store/index.js";
import { findFfmpeg } from "./img.js";
import { mimeOf } from "./inspect.js";
import { parseWav, toMono16k } from "./wav.js";
export function createMediaAccess({ root, use, config }) {
    function picture(path) {
        if (!existsSync(path))
            return null;
        const bytes = readFileSync(path), type = mimeOf(bytes);
        return type.startsWith('image/') ? { bytes, type } : null;
    }
    return {
        mimeOf,
        parseWav,
        toMono16k,
        ffmpegPath: () => findFfmpeg(config().local?.ffmpegPath || ''),
        avatar: () => picture(existsSync(dataDir('avatar.img'))
            ? dataDir('avatar.img')
            : join(root, 'data', 'assets', 'dafeiyu.jpg')),
        sticker(md5) {
            return use('stickers')?.picture?.(md5) ?? null;
        },
    };
}
