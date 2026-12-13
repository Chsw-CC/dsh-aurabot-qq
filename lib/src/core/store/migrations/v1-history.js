import { lstatSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { regular, entries } from "./v1-files.js";
import { matchesMemoryKeyword } from "../../../chat/memory-text.js";
import { personaDataDir } from "../../../persona/personas.js";
import { roomKey } from "../../bot/room.js";
import { dataDir } from "../index.js";
import { messageLogOf } from "../messages.js";
export function readRules(root) {
    const dir = join(root, 'conversation-context');
    const file = join(dir, 'forgotten.json');
    if (!regular(dir, true) || !regular(file))
        return [];
    const rules = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(rules) ||
        rules.some((r) => typeof r?.qq !== 'string' || typeof r.query !== 'string' || !Number.isFinite(r.at)))
        throw Error('V1 遗忘规则损坏');
    return rules;
}
export function historyOf(dir) {
    const logs = join(dir, 'chatlog');
    const days = entries(logs)
        .filter((f) => f.isFile() && /^\d{4}-\d\d-\d\d\.jsonl$/.test(f.name))
        .map((f) => {
        const file = join(logs, f.name);
        const { size, mtimeMs } = lstatSync(file);
        return { file, size, mtimeMs };
    });
    const file = join(dir, 'sessions.json');
    const cutoffs = days.length && regular(file) ? (JSON.parse(readFileSync(file, 'utf8')).memoryCutoffs ?? {}) : {};
    return { days, cutoffs };
}
export async function importHistory(db, cfg, personaId, botId, history, blocked, rules) {
    const dir = personaDataDir(cfg, personaId, 'chatlog');
    const journal = await messageLogOf(db, dir === dataDir('chatlog') ? '' : personaId, dir);
    let messages = 0, invalid = 0, duplicates = 0;
    for (const { file, size, mtimeMs } of history.days) {
        const stat = lstatSync(file);
        if (!stat.isFile() ||
            !lstatSync(dirname(file)).isDirectory() ||
            stat.size !== size ||
            stat.mtimeMs !== mtimeMs)
            throw Error('V1 聊天记录已变化，请重新检测');
        const rows = [];
        for (const line of readFileSync(file, 'utf8').split('\n')) {
            if (!line.trim())
                continue;
            let row;
            try {
                row = JSON.parse(line.trim());
            }
            catch {
                invalid++;
                continue;
            }
            const match = /^(private|group):(\d+)$/.exec(row?.chatId);
            if (!match ||
                !Number.isFinite(row.t) ||
                row.t <= 0 ||
                typeof row.text !== 'string' ||
                typeof row.who !== 'string') {
                invalid++;
                continue;
            }
            const type = match[1] === 'private' ? 'private' : 'group';
            const uid = String(row.uid ?? '');
            const qq = type === 'private' ? match[2] : uid;
            if (row.forgottenAt ||
                blocked.has(qq) ||
                blocked.has(uid) ||
                row.t <= history.cutoffs[qq] ||
                rules.some((r) => r.qq === qq && row.t <= r.at && (!r.query || matchesMemoryKeyword(row.text, r.query))))
                continue;
            const chatId = roomKey({ type, id: match[2], platform: 'qq', botId });
            const { t, who, text } = row;
            const payload = { t, who, text, chatId, personaId };
            if (uid)
                payload.uid = uid;
            for (const key of ['mid', 'via', 'proactive'])
                if (typeof row[key] === 'string')
                    payload[key] = row[key];
            if (Array.isArray(row.interaction))
                payload.interaction = row.interaction.filter((x) => typeof x === 'string');
            if (Array.isArray(row.images)) {
                const refs = row.images
                    .filter((ref) => typeof ref?.appid === 'string' && typeof ref.fileid === 'string')
                    .slice(0, 4);
                if (refs.length)
                    payload.images = refs.map(({ appid, fileid, file }) => ({
                        appid,
                        fileid,
                        ...(typeof file === 'string' ? { file: file.slice(0, 80) } : {}),
                    }));
            }
            rows.push(payload);
        }
        if (!rows.length)
            continue;
        const count = await journal.importDay(basename(file, '.jsonl'), rows);
        messages += count;
        duplicates += rows.length - count;
    }
    return { messages, invalid, duplicates };
}
