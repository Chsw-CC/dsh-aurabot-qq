import { importLegacyTables } from "./migrations/sqlite.js";
import { listMembership } from "../../chat/inbound/filter/global-access.js";
import { accountOwners, isOwnerOf } from "../config/owners.js";
import { permits } from "../config/permissions.js";
export const identityModel = {
    platform: 'string',
    botId: 'string',
    kind: 'string',
    id: 'string',
    name: 'string',
    alias: 'string',
    nickname: 'string',
    level: { type: 'integer', nullable: true, initial: null },
    seen: 'double',
    channelId: { type: 'json', initial: [] },
};
export const identityKeys = ['platform', 'botId', 'kind', 'id'];
const keyOf = (key) => JSON.stringify(identityKeys.map((k) => key[k]));
function normalizeChannelIds(raw) {
    let source = raw;
    if (typeof source === 'string') {
        const trimmed = source.trim();
        if (!trimmed)
            return [];
        try {
            source = JSON.parse(trimmed);
        }
        catch {
            return [];
        }
    }
    if (!Array.isArray(source))
        return [];
    const out = [];
    const seen = new Set();
    for (const item of source) {
        const id = String(item ?? '').trim();
        if (!id || seen.has(id))
            continue;
        seen.add(id);
        out.push(id);
    }
    return out;
}
export function createIdentityDirectory(location, config, updateOwners) {
    let db;
    const rows = new Map();
    let closed = false;
    let tail = Promise.resolve();
    function publish(changes) {
        for (const { key, patch } of changes) {
            const id = keyOf(key);
            if (!patch)
                rows.delete(id);
            else {
                const next = {
                    name: '',
                    nickname: '',
                    alias: '',
                    level: null,
                    seen: 0,
                    channelId: [],
                    ...rows.get(id),
                    ...key,
                    ...patch,
                };
                next.channelId = normalizeChannelIds(next.channelId);
                rows.set(id, next);
            }
        }
    }
    async function attach(service) {
        if (closed)
            throw Error('身份目录已关闭');
        service.extend('identity_subject', identityModel, { primary: [...identityKeys] });
        await service.prepared();
        const migrate = (row, tx, version) => tx.upsert('identity_subject', [
            {
                platform: row.platform,
                botId: row.botId,
                kind: row.kind,
                id: row.id,
                name: row.name || '',
                alias: row.alias || '',
                nickname: row.nickname || '',
                seen: row.seen || 0,
                level: !version && row.kind === 'user' && row.level > 3 ? 3 : row.level,
                channelId: normalizeChannelIds(row.channelId),
            },
        ]);
        await importLegacyTables(service, location(), 'identity-subjects', {
            users: migrate,
            channels: migrate,
        });
        await service.withTransaction(async (tx) => {
            for (const binding of config().owners || []) {
                const key = {
                    platform: binding.platform,
                    botId: binding.botId || '',
                    kind: 'user',
                    id: binding.userId,
                };
                if (!(await tx.get('identity_subject', key)).length)
                    await tx.create('identity_subject', { ...key, channelId: [] });
            }
        });
        const entries = await service.get('identity_subject', {});
        rows.clear();
        for (const entry of entries)
            rows.set(keyOf(entry), { ...entry, channelId: normalizeChannelIds(entry.channelId) });
        db = service;
        return () => {
            if (db === service) {
                db = undefined;
                rows.clear();
            }
        };
    }
    function update(fn, after) {
        const service = db;
        const pending = tail.then(async () => {
            if (!service || service !== db || closed)
                throw Error('身份数据库未就绪');
            const changes = [];
            const result = fn((key, patch) => changes.push({ key, patch }));
            if (changes.length)
                await service.withTransaction(async (tx) => {
                    for (const { key, patch } of changes) {
                        if (patch)
                            await tx.upsert('identity_subject', [{ ...key, ...patch }]);
                        else
                            await tx.remove('identity_subject', key);
                    }
                });
            if (service === db)
                publish(changes);
            after?.(result);
            return result;
        });
        tail = pending.catch(() => { });
        return pending;
    }
    function levels(key) {
        return [
            rows.get(keyOf(key)),
            ...(key.botId ? [rows.get(keyOf({ ...key, botId: '' }))] : []),
        ].filter((r) => r?.level != null);
    }
    function owner(key) {
        return key.kind === 'user' && (isOwnerOf(config(), key.id, key.platform, key.botId) ||
            accountOwners(config(), key.platform, key.botId).some(row => row.userId === key.id));
    }
    function level(key) {
        if (!db || closed)
            return 0;
        const membership = listMembership(config().inboundAccess, { platform: key.platform, id: key.botId }, {
            type: key.kind === 'user' ? 'private' : key.kind,
            userId: key.kind === 'user' ? key.id : '',
            channelId: key.id,
        });
        if (membership === 'blacklisted')
            return 0;
        if (owner(key)) {
            const binding = accountOwners(config(), key.platform, key.botId).find((row) => row.userId === key.id);
            return binding?.role ?? 5;
        }
        const rows = levels(key);
        if (rows.some((row) => row.level === 0))
            return 0;
        const grant = Number(rows.find((row) => row.botId === key.botId)?.level ?? rows[0]?.level ?? 1);
        return grant;
    }
    function authority(scope, message) {
        if (listMembership(config().inboundAccess, { platform: scope.platform, id: scope.botId }, message) === 'blacklisted')
            return 0;
        const user = level({ ...scope, kind: 'user', id: message.userId });
        const required = level({ ...scope, kind: message.type, id: message.channelId });
        return required > 0 && user >= required ? user : 0;
    }
    function checkRange(value) {
        if (value !== null && (!Number.isInteger(value) || value < 0 || value > 5))
            throw new Error('权限等级范围是 0 至 5');
    }
    function protectGrant(key) {
        if (key.kind === 'user' && levels(key).some((row) => Number(row.level) >= 4)) {
            throw Error('已有管理员权限，请通过授权工具或部署者控制台管理');
        }
    }
    function checkLevel(key, value) {
        checkRange(value);
        protectGrant(key);
        if (owner(key) && value !== null && value !== level(key))
            throw new Error('主人权限由接入配置管理');
    }
    function writeGrant(key, value, change) {
        checkRange(value);
        const owners = config().owners || [];
        const binding = accountOwners(config(), key.platform, key.botId).find((row) => row.userId === key.id);
        if (owner(key)) {
            if ((binding?.role ?? 5) === value)
                return;
            if (!binding?.botId ||
                !updateOwners ||
                owners.some((row) => row.platform === key.platform && row.userId === key.id && !row.botId))
                throw Error('此账号使用跨实例或内置绑定，请先在机器人设置中管理绑定');
            change(key, { level: value < 4 ? value : null });
            return () => updateOwners(value < 4
                ? owners.filter((row) => row !== binding)
                : owners.map((row) => (row === binding ? { ...row, role: value } : row)));
        }
        else {
            change(key, { level: value });
        }
    }
    function validateLevel(key, value) {
        checkLevel(key, value);
        if (!Number.isInteger(value) ||
            (key.kind === 'user' && !owner(key) && ((!key.botId && value !== 0) || value >= 4))) {
            throw Error('高权限账号需要私聊验证；跨实例规则仅用于封禁');
        }
    }
    return {
        attach,
        validateLevel,
        publish,
        authority,
        level,
        displayName(key) {
            const row = rows.get(keyOf(key));
            return row?.nickname || row?.alias || row?.name || '';
        },
        labelsFor(ids, users) {
            const found = [];
            for (const row of rows.values()) {
                if (!ids.has(row.id) || row.kind === 'private' || (row.kind === 'user') !== users)
                    continue;
                const { platform, botId, kind, id } = row;
                const label = row.nickname || row.alias || row.name;
                if (label && label !== id)
                    found.push({ platform, botId, kind, id, label });
            }
            return found;
        },
        nickname: (key) => rows.get(keyOf(key))?.nickname || '',
        channelsOf: (key) => [
            ...normalizeChannelIds(rows.get(keyOf({ ...key, kind: 'user' }))?.channelId),
        ],
        setLevel: (key, value) => update((change) => {
            validateLevel(key, value);
            if (!owner(key))
                change(key, { level: value });
        }),
        grantFromConsole(key, value) {
            return update((change) => {
                if (key.kind !== 'user' || !key.botId || !Number.isInteger(value))
                    throw Error('请选择具体机器人上的用户');
                return writeGrant(key, value, change);
            }, (apply) => apply?.());
        },
        setNickname(key, nickname) {
            return update((change) => {
                if (typeof nickname !== 'string' || nickname.length > 128)
                    throw Error('昵称最长 128 字');
                if (!rows.has(keyOf(key)))
                    return false;
                change(key, { nickname: nickname.trim() });
                return true;
            });
        },
        authorize(scope, actor, userId, value, destination = scope) {
            if (!destination.platform || !destination.botId)
                throw Error('请选择目标机器人');
            if (typeof userId !== 'string' ||
                !userId.trim() ||
                userId.length > 512 ||
                !Number.isInteger(value))
                throw new Error('请提供有效的用户 ID 和权限等级');
            const key = { ...destination, kind: 'user', id: userId.trim() };
            return update((change) => {
                const rank = authority(scope, actor);
                if (rank >= 4 && !permits(config(), rank, 'grants'))
                    throw Error('当前等级已关闭下级授权');
                const previous = levels(key);
                const boundRank = owner(key)
                    ? (accountOwners(config(), key.platform, key.botId).find((row) => row.userId === key.id)
                        ?.role ?? 5)
                    : 0;
                if (rank !== 5 && (value === 0 || previous.some((row) => row.level === 0)))
                    throw Error('只有 5 级主人可以管理黑名单');
                if (rank < 4 ||
                    boundRank >= rank ||
                    previous.some((row) => Number(row.level) >= rank) ||
                    level(key) >= rank ||
                    value >= rank)
                    throw new Error('管理员仅可为比自己权限低的账号授予低于自己的等级');
                return writeGrant(key, value, change);
            }, (apply) => apply?.());
        },
        unblockUser(scope, actor, userId) {
            return update((change) => {
                if (authority(scope, actor) !== 5)
                    throw Error('只有 5 级主人可以解除用户封禁');
                const key = { ...scope, kind: 'user', id: userId };
                if (rows.get(keyOf(key))?.level !== 0)
                    return false;
                change(key, { level: null });
                return true;
            });
        },
        async observe(scope, message) {
            if (!db)
                return 0;
            await update((change) => {
                const seen = Date.now();
                const userKey = { ...scope, kind: 'user', id: message.userId };
                const existing = rows.get(keyOf(userKey));
                const existingChannels = normalizeChannelIds(existing?.channelId);
                const sharedChannel = message.type === 'group' || message.type === 'channel'
                    ? String(message.channelId || '').trim()
                    : '';
                const userPatch = { seen, ...(message.userName && { name: message.userName }) };
                if (sharedChannel && !existingChannels.includes(sharedChannel)) {
                    userPatch.channelId = [...existingChannels, sharedChannel];
                }
                else if (!existing) {
                    userPatch.channelId = existingChannels;
                }
                change(userKey, userPatch);
                change({ ...scope, kind: message.type, id: message.channelId }, { seen, ...(message.channelName && { name: message.channelName }) });
            });
            return authority(scope, message);
        },
        list(table, platform, botId, query, limit, offset) {
            const matches = [...rows.values()].filter((r) => (r.kind === 'user') === (table === 'users') &&
                (!platform || r.platform === platform) &&
                (!botId || r.botId === botId) &&
                (!query || [r.id, r.name, r.alias].some((v) => v.includes(query))));
            matches.sort((a, b) => {
                for (const k of identityKeys) {
                    if (a[k] !== b[k])
                        return a[k] < b[k] ? -1 : 1;
                }
                return 0;
            });
            return {
                rows: matches
                    .slice(offset, offset + limit)
                    .map((r) => ({
                    ...r,
                    channelId: normalizeChannelIds(r.channelId),
                    owner: owner(r),
                    effective: level(r),
                })),
                more: matches.length > offset + limit,
            };
        },
        edit(key, alias, value) {
            return update((change) => {
                checkLevel(key, value);
                if (key.kind === 'user' && value !== null && value >= 4 && !owner(key))
                    throw Error('管理员身份需要私聊验证');
                change(key, { alias, level: owner(key) ? null : value });
            });
        },
        remove(key) {
            return update((change) => {
                protectGrant(key);
                change(key, null);
            });
        },
        close() {
            closed = true;
            db = undefined;
            rows.clear();
        },
    };
}
