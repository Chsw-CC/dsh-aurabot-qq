import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createStats } from "../../modules/chat/store/stats.js";
export function createMessageCounts(directory, log) {
    const file = join(directory, 'message-counts.json');
    const bots = join(directory, 'bots');
    const stats = createStats({ file, log });
    if (!existsSync(file) && existsSync(bots)) {
        for (const account of readdirSync(bots, { withFileTypes: true })) {
            if (!account.isDirectory())
                continue;
            const old = createStats({ file: join(bots, account.name, 'stats.json'), log }).value;
            for (const key of ['received', 'sent', 'voice', 'stickers', 'images', 'videos'])
                stats.value[key] += old[key];
        }
        stats.save(true);
    }
    function sent(elements) {
        stats.bump('sent');
        const media = new Set();
        for (const e of elements) {
            if (e.type === 'image' || e.type === 'img')
                media.add(e.attrs?.sticker ? 'stickers' : 'images');
            else if (e.type === 'voice' || e.type === 'audio' || e.type === 'record')
                media.add('voice');
            else if (e.type === 'video')
                media.add('videos');
            else if (e.type === 'sticker' || e.type === 'face')
                media.add('stickers');
        }
        for (const type of media)
            stats.bump(type);
    }
    return { stats, sent };
}
