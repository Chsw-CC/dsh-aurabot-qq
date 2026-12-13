import { createHash } from 'node:crypto';
import { readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir, writeJson } from "../index.js";
import { regular } from "./v1-files.js";
const hash = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
function rows(path) {
    if (!regular(path))
        return [];
    const list = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
    if (!Array.isArray(list))
        throw Error('提醒列表格式错误');
    return list;
}
export function futureReminders(dir, root, owner) {
    const folder = join(dir, 'purpose');
    const file = join(folder, 'reminders.json');
    const source = regular(folder, true) && regular(file)
        ? file
        : dir === root
            ? join(root, 'speakup-reminders.json')
            : '';
    if (!source)
        return [];
    const now = Date.now();
    return rows(source).flatMap((row) => {
        const at = Number(row?.at), note = String(row?.note || '')
            .trim()
            .slice(0, 500);
        if (!row?.id ||
            !note ||
            !Number.isFinite(new Date(at).getTime()) ||
            at <= now ||
            row.attempts > 0 ||
            row.cancelled ||
            row.sent ||
            row.done ||
            row.firedAt ||
            row.sentAt ||
            row.cancelledAt ||
            (row.status && !['pending', 'scheduled'].includes(row.status)) ||
            (row.expiresAt && row.expiresAt <= now))
            return [];
        const date = new Date(at);
        const pad = (n) => String(n).padStart(2, '0');
        const atText = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
        return [
            {
                id: 'v1-' + hash(String(row.id), owner, String(at), note),
                owner,
                note,
                at,
                atText,
                createdAt: Number(row.createdAt) || at,
                nextAt: at,
                expiresAt: at + 15 * 60000,
                attempts: 0,
                lastError: '',
                careTopic: '',
                careReviewed: false,
            },
        ];
    });
}
function merge(path, items) {
    const list = rows(path);
    const before = list.length;
    for (const item of items)
        if (item.at > Date.now() &&
            !list.some((r) => r.id === item.id || (item.owner === r.owner && item.at === r.at && item.note === r.note)))
            list.push(item);
    if (list.length > before)
        writeJson(path, list);
    return list.length - before;
}
const pending = (bot, owner) => dataDir('purpose', 'pending-v1', hash(bot, owner) + '.json');
export function queueReminders(bot, owner, items) {
    if (!/^\d+$/.test(owner))
        throw Error('缺少原主人 QQ，无法安全转交提醒');
    return merge(pending(bot, owner), items);
}
export function acceptReminders(bot, owner, file) {
    const path = pending(bot, owner);
    if (!regular(path))
        return;
    merge(file, rows(path).filter((r) => r.owner === owner));
    unlinkSync(path);
}
