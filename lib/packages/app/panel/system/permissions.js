import { registerIdentityRoutes } from "./identity.js";
import { privatePermissionCatalog, changePermissions, changePrivateWhitelist, } from "../../../../src/chat/policy/rules/permission.js";
import { normalizeCommandOverride } from "../../../../src/core/pipeline/overrides.js";
export function registerPermissionRoutes({ http, logger, pipeline, getConfig, setConfig, bots, directory, }) {
    registerIdentityRoutes(http, directory);
    const { route, query, readBody } = http;
    route('/logs', async (req) => {
        const q = query(req);
        return {
            ok: true,
            entries: logger.recent(Number(q.limit) || 300, {
                level: (q.level || ''),
                area: q.area || '',
            }),
        };
    });
    route('/persona/targets', async (req) => {
        const { platform, botId } = query(req);
        const known = directory.list('channels', platform, botId || '', '', 100, 0).rows;
        const rows = new Map(known
            .filter((row) => row.kind !== 'private')
            .map((row) => [
            row.kind + ':' + row.id,
            { id: row.id, kind: row.kind, name: row.alias || row.name || row.id },
        ]));
        for (const user of directory.list('users', platform, botId || '', '', 100, 0).rows)
            rows.set('private:' + user.id, {
                kind: 'private',
                id: user.id,
                name: user.alias || user.name || user.id,
            });
        const online = bots
            .list()
            .filter((b) => b.platform === platform && (!botId || b.id === botId) && b.status === 'online');
        await Promise.all(online.map(async (b) => {
            const [friends, guilds] = await Promise.all([
                b.getFriendList().catch(() => []),
                b.getGuildList().catch(() => []),
            ]);
            for (const f of friends)
                rows.set('private:' + f.id, { kind: 'private', id: f.id, name: f.name || f.id });
            for (const g of guilds.slice(0, 50)) {
                const channels = await b.getChannelList(g.id).catch(() => []);
                const texts = channels.filter((c) => c.type === 'text');
                if (!texts.length)
                    rows.set('group:' + g.id, { kind: 'group', id: g.id, name: g.name || g.id });
                for (const c of texts)
                    rows.set('group:' + c.id, { kind: 'group', id: c.id, name: c.name || c.id });
            }
        }));
        return { ok: true, rows: [...rows.values()] };
    });
    route('/commands', async () => ({ ok: true, list: pipeline.list() }));
    route('/commands/save', async (req) => {
        if (req.method !== 'POST' ||
            !/^application\/json(?:\s*;|$)/i.test(String(req.headers?.['content-type'] || '')))
            return { ok: false, message: '指令设置需要 POST JSON 请求' };
        const body = (await readBody(req)) || {};
        const name = String(body.name || '').trim();
        if (!name)
            return { ok: false, message: '缺少指令名称' };
        const cur = getConfig();
        const nextCommands = { ...(cur.commands || {}) };
        if (body.reset === true || body.override === null) {
            delete nextCommands[name];
        }
        else {
            const normalized = normalizeCommandOverride(body.override);
            if (normalized)
                nextCommands[name] = normalized;
            else
                delete nextCommands[name];
        }
        setConfig({ ...cur, commands: nextCommands });
        return { ok: true, list: pipeline.list(), commands: getConfig().commands };
    });
    route('/permissions/catalog', async () => ({
        ok: true,
        list: privatePermissionCatalog(pipeline.list()),
    }));
    route('/permissions/subject', async (req) => {
        if (req.method !== 'POST' ||
            !/^application\/json(?:\s*;|$)/i.test(String(req.headers?.['content-type'] || '')))
            return { ok: false, message: '权限修改需要 POST JSON 请求' };
        const body = await readBody(req);
        const result = changePermissions(getConfig(), body || {}, pipeline.list());
        if (!result.ok)
            return result;
        setConfig(result.config);
        return { ok: true };
    });
    route('/permissions/private-batch', async (req) => {
        if (req.method !== 'POST' ||
            !/^application\/json(?:\s*;|$)/i.test(String(req.headers?.['content-type'] || '')))
            return { ok: false, message: '私聊名单修改需要 POST JSON 请求' };
        const body = await readBody(req);
        const result = changePrivateWhitelist(getConfig(), body || {});
        if (!result.ok)
            return result;
        if (result.config)
            setConfig(result.config);
        return {
            ok: true,
            changed: result.changed,
            skipped: result.skipped,
            message: `已加入私聊白名单 ${result.changed} 人，跳过 ${result.skipped} 个重复、已存在或主人号码`,
        };
    });
    route('/permissions/access-names', async () => {
        const access = getConfig().inboundAccess || {};
        const names = {};
        const resolve = async (users, rules) => {
            const byId = new Map();
            const remember = (platform, botId, id, label) => {
                if (!label || label === id)
                    return;
                for (const [source, scope] of [
                    [platform, botId],
                    [platform, ''],
                    ['*', ''],
                ]) {
                    const key = JSON.stringify([users, source, scope, id]);
                    if (!byId.has(key))
                        byId.set(key, new Set());
                    byId.get(key).add(label);
                }
            };
            const keyOf = (rule) => JSON.stringify([users, rule.platform, rule.botId || '', rule.id]);
            const exact = rules.filter((r) => !r.id.includes('*'));
            if (!exact.length)
                return;
            const wanted = new Set(exact.map((rule) => rule.id));
            for (const row of directory.labelsFor(wanted, users))
                remember(row.platform, row.botId, row.id, row.label);
            const online = bots.list().filter((bot) => bot.status === 'online');
            await Promise.all(online.map(async (bot) => {
                const missing = exact.filter((r) => (r.platform === bot.platform || (r.platform === '*' && online.length === 1)) &&
                    (!r.botId || r.botId === bot.id) &&
                    !byId.has(keyOf(r)));
                if (!missing.length)
                    return;
                const ids = new Set(missing.map((r) => r.id));
                try {
                    const contacts = users ? await bot.getFriendList() : await bot.getGuildList();
                    for (const row of contacts)
                        if (ids.has(row.id))
                            remember(bot.platform, bot.id, row.id, row.name || row.nick);
                }
                catch {
                }
            }));
            for (const rule of exact) {
                const key = keyOf(rule);
                const found = byId.get(key);
                if (found?.size === 1)
                    names[key] = [...found][0];
            }
        };
        await Promise.all([
            resolve(true, [...(access.privateUsers || []), ...(access.blockedUsers || [])]),
            resolve(false, [...(access.groups || []), ...(access.blockedGroups || [])]),
        ]);
        return { ok: true, names };
    });
    route('/permissions/friends', async (req) => {
        try {
            const { platform, botId } = query(req);
            if (!platform || !botId)
                return { ok: false, message: '请选择要读取好友的机器人账号' };
            const bot = bots.get(String(botId), String(platform));
            if (!bot || bot.status !== 'online')
                return { ok: false, message: '所选机器人当前未上线' };
            const friends = (await bot.getFriendList()).map((user) => ({
                id: user.id,
                name: user.name || user.nick || user.id,
            }));
            return { ok: true, platform: bot.platform, botId: bot.id, friends };
        }
        catch (error) {
            return { ok: false, message: '读取好友失败：' + (error.message || String(error)) };
        }
    });
}
