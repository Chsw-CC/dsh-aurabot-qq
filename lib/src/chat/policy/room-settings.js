const sections = ['group', 'chat', 'files', 'media'];
export function chatSettingsKey(target) {
    return JSON.stringify([target.platform, target.type, target.id]);
}
export function withRoomGroup(cfg, key, group) {
    const rooms = { ...cfg.chatRooms };
    const settings = { ...rooms[key] };
    if (Object.keys(group).length)
        settings.group = group;
    else
        delete settings.group;
    if (Object.keys(settings).length)
        rooms[key] = settings;
    else
        delete rooms[key];
    return { ...cfg, chatRooms: rooms };
}
function object(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}
export function inputWaitLimit(value, fallback) {
    const seconds = typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
    return Number.isFinite(seconds) ? Math.max(30, Math.min(90, Math.round(seconds))) : fallback;
}
export function normalizeRoomSettings(value) {
    if (!object(value))
        return {};
    return Object.fromEntries(Object.entries(value)
        .filter(([key, patch]) => {
        if (!object(patch))
            return false;
        try {
            const scope = JSON.parse(key);
            return (Array.isArray(scope) &&
                scope.length === 3 &&
                ['group', 'private', 'channel'].includes(scope[1]) &&
                [scope[0], scope[2]].every((id) => typeof id === 'string' && id.trim()) &&
                JSON.stringify(scope) === key);
        }
        catch {
            return false;
        }
    })
        .map(([key, patch]) => {
        const { merge: retired, ...settings } = patch;
        if (object(settings.chat) && Object.hasOwn(settings.chat, 'maxInputWaitSec')) {
            const chat = { ...settings.chat };
            const limit = inputWaitLimit(chat.maxInputWaitSec, NaN);
            if (Number.isFinite(limit))
                chat.maxInputWaitSec = limit;
            else
                delete chat.maxInputWaitSec;
            settings.chat = chat;
        }
        if (object(settings.files)) {
            const { maxMB: retiredLimit, ...files } = settings.files;
            settings.files = files;
        }
        if (object(settings.media)) {
            const { receiveImages, maxImageMB, ...media } = settings.media;
            settings.media = media;
        }
        return [key, settings];
    }));
}
function changes(base, next) {
    const patch = {};
    for (const key of Object.keys(base)) {
        if ([
            'overrides',
            'moduleOnlyGroups',
            'disabledGroups',
            '__proto__',
            'constructor',
            'prototype',
        ].includes(key) ||
            !Object.hasOwn(next, key))
            continue;
        const a = base[key], b = next[key];
        if (object(a) && object(b)) {
            const nested = changes(a, b);
            if (Object.keys(nested).length)
                patch[key] = nested;
        }
        else if (JSON.stringify(a) !== JSON.stringify(b))
            patch[key] = b;
    }
    return patch;
}
export function roomSettingsDiff(base, next) {
    const patch = {};
    for (const key of sections) {
        const values = changes(base[key] || {}, next[key] || {});
        if (Object.keys(values).length)
            patch[key] = values;
    }
    return patch;
}
function apply(base, patch) {
    const result = { ...base };
    for (const [key, value] of Object.entries(patch)) {
        if (!Object.hasOwn(base, key) ||
            [
                'overrides',
                'moduleOnlyGroups',
                'disabledGroups',
                '__proto__',
                'constructor',
                'prototype',
            ].includes(key))
            continue;
        result[key] = object(base[key]) && object(value) ? apply(base[key], value) : value;
    }
    return result;
}
export function roomSettings(base, key) {
    const patch = key && base.chatRooms?.[key];
    if (!object(patch))
        return base;
    const result = { ...base };
    for (const key of sections)
        if (object(patch[key]))
            result[key] = apply(base[key] || {}, patch[key]);
    if (object(result.files) && object(base.files))
        result.files = { ...result.files, maxMB: base.files.maxMB };
    if (object(patch.group) && key && object(base.group?.overrides)) {
        const [, , id] = JSON.parse(key);
        if (Object.hasOwn(base.group.overrides, id)) {
            const inherited = { ...base.group.overrides[id] };
            for (const field of Object.keys(patch.group))
                delete inherited[field];
            result.group = { ...result.group, overrides: { ...base.group.overrides, [id]: inherited } };
        }
    }
    return result;
}
