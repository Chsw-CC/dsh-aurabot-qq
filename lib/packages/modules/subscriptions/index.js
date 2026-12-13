import { createHash, randomInt } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { listMembership } from "../../../src/chat/inbound/filter/global-access.js";
export const name = '订阅推送中心';
export const description = '将订阅来源连到白名单中的群、频道和私聊。';
export const kind = 'service';
export const botScoped = false;
export const inject = ['database', 'identity-directory'];
const key = (t) => JSON.stringify([t.platform, t.botId, t.selfId, t.type, t.id]);
const scope = (plugin, feature) => JSON.stringify([plugin, feature]);
const digest = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
function storage(file) {
    const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    return {
        data,
        save() {
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file + '.tmp', JSON.stringify(data));
            renameSync(file + '.tmp', file);
        },
    };
}
function listed(ctx, t) {
    const bot = ctx.bots.get(t.botId, t.platform);
    const gate = ctx.root.config.inboundAccess;
    if (!bot ||
        !gate ||
        !t.selfId ||
        bot.selfId !== t.selfId ||
        bot.platform !== t.platform ||
        bot.id !== t.botId)
        return false;
    const whole = gate.allBots?.some((b) => b.platform === t.platform && b.botId === t.botId);
    return (listMembership(gate, bot, { type: t.type, channelId: t.id, userId: t.type === 'private' ? t.id : '' }, !!whole) === 'whitelisted');
}
export function destinations(ctx) {
    const directory = ctx.require('identity-directory');
    const result = new Map();
    const gate = ctx.root.config.inboundAccess;
    if (!gate)
        return result;
    for (const bot of ctx.bots.list()) {
        if (!bot.selfId)
            continue;
        const add = (id, type, name = '', seenIn = []) => {
            const t = { platform: bot.platform, botId: bot.id, selfId: bot.selfId, type, id };
            if (!id || id.endsWith('*') || !listed(ctx, t))
                return;
            const k = key(t);
            if (!result.has(k) || name)
                result.set(k, { ...t, key: k, name: name || id, seenIn, online: bot.status === 'online' });
        };
        const channels = new Map();
        for (const table of ['channels', 'users']) {
            const { rows } = directory.list(table, bot.platform, bot.id, '', Number.MAX_SAFE_INTEGER, 0);
            for (const row of rows) {
                const type = row.kind === 'user' ? 'private' : row.kind;
                if (row.kind === 'private')
                    continue;
                const label = row.alias || row.name || row.nickname || row.id;
                const seenIn = type === 'private'
                    ? row.channelId.filter((id) => channels.has(id)).map((id) => channels.get(id))
                    : [];
                add(row.id, type, label, seenIn);
                if (type !== 'private' &&
                    result.has(key({ platform: bot.platform, botId: bot.id, selfId: bot.selfId, type, id: row.id })))
                    channels.set(row.id, label);
            }
        }
        for (const rule of gate.groups)
            if (!channels.has(rule.id))
                add(rule.id, 'group');
        for (const rule of gate.privateUsers)
            add(rule.id, 'private');
    }
    return result;
}
export function selectTargets(routes, pick = (n) => randomInt(n)) {
    const chosen = new Set();
    for (const r of routes) {
        if (!r.targets.length || (r.chance < 100 && pick(100) >= r.chance))
            continue;
        const targets = r.mode === 'one' ? [r.targets[pick(r.targets.length)]] : r.targets;
        for (const k of targets)
            chosen.add(k);
    }
    return [...chosen];
}
const ids = (v) => {
    if (Array.isArray(v))
        return v.flatMap(ids);
    if (typeof v === 'string' || typeof v === 'number')
        return [String(v)];
    const r = v;
    return r?.id || r?.message_id ? [String(r.id ?? r.message_id)] : [];
};
function validate(features) {
    if (!Array.isArray(features) ||
        features.some((f) => !f ||
            typeof f.name !== 'string' ||
            !f.name.trim() ||
            typeof f.id !== 'string' ||
            !f.id.trim()) ||
        new Set(features.map((f) => f.id)).size !== features.length)
        throw Error('订阅来源 ID 或名称无效，或 ID 重复');
}
async function readFeatures(source, id) {
    if (typeof source.features !== 'function')
        return source.features;
    const entries = await source.features(id);
    validate(entries);
    if (entries.some((entry) => !Array.isArray(entry.origins)))
        throw Error('缺少来源的订阅会话');
    return entries;
}
const dynamic = (entry) => 'origins' in entry;
const bindings = (entry) => Object.fromEntries(entry.origins.map((t) => [key(t), t.binding || key(t)]));
const bindingRevision = (entry) => dynamic(entry)
    ? digest(Object.entries(bindings(entry)).sort(([a], [b]) => a.localeCompare(b)))
    : undefined;
export function apply(ctx) {
    const sources = new Map();
    const plans = storage(ctx.dataDir('routes.json'));
    const ledger = storage(ctx.dataDir('dispatch.json'));
    const get = (plugin, feature) => plans.data[scope(plugin, feature)];
    function currentPlan(plugin, entry) {
        const plan = get(plugin, entry.id);
        if (!plan?.custom || !plan.bindings || !dynamic(entry))
            return plan;
        const before = plan.bindings;
        const after = bindings(entry);
        const same = (k) => before[k] !== undefined && before[k] === after[k];
        const added = Object.keys(after).filter((k) => !same(k));
        if (!added.length && Object.keys(before).every(same))
            return plan;
        const retain = Object.keys(before).some(same);
        const routes = retain
            ? plan.routes
                .map((r) => ({
                ...r,
                targets: r.targets.filter((k) => before[k] === undefined || same(k)),
            }))
                .filter((r) => r.targets.length)
            : [];
        if (retain && added.length && plan.routes.length)
            routes.push({ mode: 'all', chance: 100, targets: added });
        const next = { routes, revision: plan.revision + 1, custom: retain, bindings: after };
        const id = scope(plugin, entry.id);
        plans.data[id] = next;
        try {
            plans.save();
        }
        catch (error) {
            plans.data[id] = plan;
            throw error;
        }
        return next;
    }
    function inherited(plugin, origin) {
        const from = key(origin);
        const config = ctx.root.config.ext?.['shangxueink/subscription-router'];
        const rule = config?.rules?.find((r) => r.origin === from && (r.plugin === plugin || r.plugin === plugin.split('@')[0]));
        return {
            mode: rule?.mode ?? 'all',
            chance: 100,
            targets: rule ? [...new Set(rule.targets)] : [from],
        };
    }
    const panel = { access: 'panel' };
    ctx.server.get('/subscriptions/board', async () => {
        const targets = destinations(ctx);
        const catalog = await Promise.all([...sources].map(async ([plugin, s]) => {
            const entries = await readFeatures(s);
            const shared = typeof s.features === 'function' ? [] : ((await s.origins?.()) ?? []);
            return {
                plugin,
                name: s.name,
                emptyHint: s.emptyHint,
                features: entries.map((f) => {
                    const saved = currentPlan(plugin, f);
                    const defaults = [];
                    const direct = new Set();
                    for (const t of dynamic(f) ? f.origins : shared) {
                        if (!listed(ctx, t))
                            continue;
                        if (dynamic(f))
                            direct.add(key(t));
                        else {
                            const r = inherited(plugin, t);
                            if (r.mode === 'all')
                                for (const k of r.targets)
                                    direct.add(k);
                            else
                                defaults.push(r);
                        }
                    }
                    if (direct.size)
                        defaults.unshift({ mode: 'all', chance: 100, targets: [...direct] });
                    return {
                        id: f.id,
                        name: f.name,
                        identity: f.identity,
                        description: f.description,
                        revision: saved?.revision ?? 0,
                        bindingRevision: bindingRevision(f),
                        custom: !!saved?.custom,
                        routes: saved?.custom ? saved.routes : defaults,
                    };
                }),
            };
        }));
        return { ok: true, sources: catalog, targets: [...targets.values()] };
    }, panel);
    ctx.server.post('/subscriptions/board', async (req) => {
        const { plugin, feature, revision, bindingRevision: expected, routes, reset, } = await ctx.server.body(req);
        const error = (message) => ({ ok: false, message });
        const source = sources.get(plugin);
        if (!source || typeof feature !== 'string')
            return error('来源已停用，请刷新。');
        const entry = (await readFeatures(source, feature)).find((f) => f.id === feature);
        if (!entry || sources.get(plugin) !== source)
            return error('来源已停用或已退订，请刷新。');
        if (expected !== undefined && expected !== bindingRevision(entry))
            return error('订阅名单已变化，请刷新后再编辑。');
        const id = scope(plugin, feature);
        const previous = currentPlan(plugin, entry);
        if ((previous?.revision ?? 0) !== revision)
            return error('设置已在其他页面更改，请刷新后重试。');
        if (!Array.isArray(routes) || routes.length > 100)
            return error('最多设置 100 组投递。');
        const targets = destinations(ctx);
        const next = [];
        if (reset !== true)
            for (const r of routes) {
                if (!r ||
                    !['one', 'all'].includes(r.mode) ||
                    !Number.isInteger(r.chance) ||
                    r.chance < 1 ||
                    r.chance > 100 ||
                    !Array.isArray(r.targets) ||
                    !r.targets.length ||
                    r.targets.some((k) => typeof k !== 'string' || !targets.has(k)))
                    return error('请检查策略和白名单，移除已失效的目标。');
                next.push({ mode: r.mode, chance: r.chance, targets: [...new Set(r.targets)] });
            }
        plans.data[id] = {
            routes: next,
            revision: revision + 1,
            custom: reset !== true,
            ...(dynamic(entry) && { bindings: bindings(entry) }),
        };
        try {
            plans.save();
        }
        catch (e) {
            if (previous)
                plans.data[id] = previous;
            else
                delete plans.data[id];
            throw e;
        }
        return { ok: true, revision: revision + 1 };
    }, panel);
    const fail = () => ({ ok: false, receipts: [] });
    async function deliver(plugin, n, signal) {
        const source = sources.get(plugin);
        if (!source ||
            typeof n.feature !== 'string' ||
            !n.feature ||
            signal?.aborted ||
            ctx.signal.aborted ||
            !ctx.root.config.enabled ||
            ctx.root.config.debug)
            return fail();
        const entry = (await readFeatures(source, n.feature)).find((f) => f.id === n.feature);
        if (!entry || sources.get(plugin) !== source)
            return fail();
        const plan = currentPlan(plugin, entry);
        const active = () => !ctx.signal.aborted &&
            !signal?.aborted &&
            ctx.root.config.enabled &&
            !ctx.root.config.debug &&
            sources.get(plugin) === source &&
            get(plugin, n.feature) === plan &&
            (n.expiresAt ?? Infinity) > Date.now();
        if (!active() || typeof n.key !== 'string' || !n.key)
            return fail();
        const origin = n.source;
        if (dynamic(entry)) {
            if (!origin || !entry.origins.some((t) => key(t) === key(origin)))
                return fail();
        }
        else if (!plan?.custom &&
            (!origin || !source.origins || !(await source.origins()).some((t) => key(t) === key(origin))))
            return fail();
        if (!active() || (!plan?.custom && !listed(ctx, origin)))
            return fail();
        const routes = plan?.custom
            ? plan.routes
            : dynamic(entry)
                ? [{ mode: 'all', chance: 100, targets: [key(origin)] }]
                : [inherited(plugin, origin)];
        const allowed = new Map();
        for (const route of routes)
            for (const k of route.targets) {
                try {
                    const [platform, botId, selfId, type, id] = JSON.parse(k);
                    const t = { platform, botId, selfId, type, id };
                    if (['channel', 'private', 'group'].includes(type) && listed(ctx, t))
                        allowed.set(k, t);
                }
                catch {
                    continue;
                }
            }
        if (!allowed.size)
            return fail();
        const now = Date.now();
        const id = digest([plugin, n.feature, plan?.custom ? '' : key(origin), n.key]);
        for (const k in ledger.data)
            if (ledger.data[k].expires <= now)
                delete ledger.data[k];
        let row = ledger.data[id];
        if (!row) {
            const eligible = routes.map((r) => ({
                ...r,
                targets: r.targets.filter((k) => allowed.has(k)),
            }));
            row = ledger.data[id] = {
                selected: selectTargets(eligible),
                done: [],
                attempts: 0,
                retryAt: 0,
                expires: Math.min(n.expiresAt ?? Infinity, now + 86400000),
            };
            ledger.save();
        }
        const receipts = [];
        if (row.done.length === row.selected.length)
            return { ok: true, receipts };
        if (row.retryAt > now || row.attempts >= 6)
            return fail();
        row.retryAt = now + Math.min(120000, 5000 * 2 ** row.attempts++);
        ledger.save();
        for (const k of row.selected) {
            if (!active())
                return fail();
            const t = allowed.get(k);
            if (row.done.includes(k) || !t || !listed(ctx, t) || (!plan?.custom && !listed(ctx, origin)))
                continue;
            try {
                const bot = ctx.bots.get(t.botId, t.platform);
                if (!bot || bot.status !== 'online' || bot.selfId !== t.selfId)
                    continue;
                const receipt = t.type === 'private'
                    ? await bot.sendPrivateMessage(t.id, n.content)
                    : await bot.sendMessage(t.id, n.content);
                if (!ctx.text.sent(receipt))
                    throw Error('未确认');
                row.done.push(k);
                receipts.push({ target: t, ids: ids(receipt) });
                ledger.save();
            }
            catch {
                ctx.logger.warn(plugin + ' 订阅投递未确认，等待来源重试');
            }
        }
        return { ok: row.selected.length === row.done.length, receipts };
    }
    let queue = Promise.resolve();
    const service = {
        register(plugin, s) {
            if (sources.has(plugin) ||
                !s.name ||
                (typeof s.features !== 'function' && !s.features?.length))
                throw Error('订阅来源或功能重复、无效');
            if (typeof s.features !== 'function')
                validate(s.features);
            sources.set(plugin, s);
            return () => {
                if (sources.get(plugin) === s)
                    sources.delete(plugin);
            };
        },
        configured(plugin, feature) {
            const plan = get(plugin, feature);
            return plan?.custom ? !!plan.routes.length : undefined;
        },
        publish(plugin, n, signal) {
            const job = queue.then(() => deliver(plugin, n, signal));
            queue = job.then(() => { }, () => { });
            return job;
        },
    };
    ctx.provide('subscriptions', service);
    ctx.on('dispose', () => queue);
}
