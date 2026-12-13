import { ownerId } from "../../../../src/core/config/owners.js";
import { isSharedRoom, sameRoomKind } from "../../../../src/core/bot/room.js";
import { isChatId } from "../../../../src/core/bot/id.js";
import { AFFINITY_HISTORY_LIMIT, DEFAULT_AFFINITY, affinityLabel, applyAffinityDelta, clampAffinity, normalizeAffinity, } from "./affinity.js";
export function createPeople(deps) {
    const { load, save, remembers, canProfile, rememberedKey, profileKey, getConfig, onPersonChanged, } = deps;
    function personKey(chat) {
        if (isSharedRoom(chat.chatId))
            return chat.kind === 'group' || chat.kind === 'channel' ? chat.chatId : '';
        return chat.kind === 'private' && sameRoomKind(chat.chatId, 'private', chat.userId)
            ? chat.chatId
            : '';
    }
    function insightsOf(key, state = load()) {
        return rememberedKey(key) ? (state.insights || {})[key] || [] : [];
    }
    function setInsights(key, list, name) {
        if (!profileKey(key))
            return false;
        const s = load();
        s.insights = s.insights || {};
        s.insightNames = s.insightNames || {};
        s.insights[key] = list.slice(0, 8);
        if (name)
            s.insightNames[key] = name;
        s.rev = (s.rev || 0) + 1;
        save(s);
        return true;
    }
    function styleOf(key, state = load()) {
        return rememberedKey(key) ? (state.styles || {})[key] || [] : [];
    }
    function setStyle(key, list) {
        if (!profileKey(key))
            return false;
        const s = load();
        s.styles = s.styles || {};
        s.styles[key] = list
            .map((t) => String(t).trim().slice(0, 40))
            .filter(Boolean)
            .slice(0, key === 'self' ? 6 : 5);
        s.rev = (s.rev || 0) + 1;
        save(s);
        return true;
    }
    function profileOf(qq, state = load()) {
        if (!remembers(qq, state))
            return null;
        const old = (state.profiles || {})[String(qq)] || null;
        if ((state.dirtyProfiles || {})[String(qq)])
            return old ? { ...old, stale: true } : null;
        return old;
    }
    function setProfile(qq, text, name = '') {
        if (!canProfile(qq))
            return false;
        const s = load();
        s.profiles = s.profiles || {};
        const id = String(qq);
        const existing = s.profiles[id] || {};
        const affinity = typeof existing.affinity === 'number' ? clampAffinity(existing.affinity) : DEFAULT_AFFINITY;
        const t = String(text || '')
            .trim()
            .slice(0, 200);
        if (t)
            s.profiles[id] = {
                ...existing,
                affinity,
                text: t,
                name: name || existing.name || '',
                at: Date.now(),
            };
        else if (s.profiles[id])
            s.profiles[id] = { ...existing, affinity, text: '' };
        if (s.dirtyProfiles)
            delete s.dirtyProfiles[id];
        s.rev = (s.rev || 0) + 1;
        save(s);
        onPersonChanged?.(id);
    }
    function affinityOf(qq, state = load()) {
        const id = String(qq || '');
        if (!id)
            return normalizeAffinity(null);
        return normalizeAffinity((state.profiles || {})[id]);
    }
    function nudgeAffinity(qq, rawDelta, reason = '', chatId = '') {
        const id = String(qq || '').trim();
        if (!isChatId(id))
            return { ok: false, message: '用户 ID 不对' };
        if (!remembers(id))
            return { ok: false, message: '已设置不再记住这个人' };
        const raw = Number(rawDelta);
        if (!Number.isFinite(raw) || raw === 0)
            return { ok: false, message: '好感度变化值为 0' };
        const s = load();
        s.profiles = s.profiles || {};
        const existing = { ...(s.profiles[id] || {}) };
        const current = normalizeAffinity(existing);
        const next = applyAffinityDelta(current.score, raw);
        const event = {
            at: Date.now(),
            delta: next.delta,
            rawDelta: next.rawDelta,
            from: next.from,
            to: next.to,
            reason: String(reason || '')
                .trim()
                .slice(0, 120),
            ...(chatId ? { chatId: String(chatId) } : {}),
        };
        const events = [...current.events, event].slice(-AFFINITY_HISTORY_LIMIT);
        s.profiles[id] = {
            ...existing,
            affinity: next.to,
            affinityEvents: events,
            at: existing.at || Date.now(),
        };
        s.rev = (s.rev || 0) + 1;
        save(s);
        onPersonChanged?.(id);
        return { ok: true, ...next, label: affinityLabel(next.to), event };
    }
    function setAffinity(qq, targetScore, reason = '手动调整') {
        const id = String(qq || '').trim();
        if (!isChatId(id))
            return { ok: false, message: '用户 ID 不对' };
        if (!remembers(id))
            return { ok: false, message: '先撤销不再记住，才能调整好感度' };
        const target = Number(targetScore);
        if (!Number.isFinite(target))
            return { ok: false, message: '好感度数值不对' };
        const s = load();
        s.profiles = s.profiles || {};
        const existing = { ...(s.profiles[id] || {}) };
        const current = normalizeAffinity(existing);
        const to = clampAffinity(target);
        const delta = Math.round((to - current.score) * 10) / 10;
        const event = {
            at: Date.now(),
            delta,
            rawDelta: delta,
            from: current.score,
            to,
            reason: String(reason || '手动调整')
                .trim()
                .slice(0, 120) || '手动调整',
        };
        const events = delta !== 0 ? [...current.events, event].slice(-AFFINITY_HISTORY_LIMIT) : current.events;
        s.profiles[id] = {
            ...existing,
            affinity: to,
            affinityEvents: events,
            at: existing.at || Date.now(),
        };
        s.rev = (s.rev || 0) + 1;
        save(s);
        onPersonChanged?.(id);
        return {
            ok: true,
            from: current.score,
            to,
            delta,
            label: affinityLabel(to),
            message: `好感度已设为 ${to}（${affinityLabel(to)}）`,
        };
    }
    function personTags(qq, state = load()) {
        const tags = (state.profiles || {})[String(qq)]?.tags;
        const owner = String(qq) === String(ownerId(getConfig()) || '');
        return Array.isArray(tags)
            ? tags.filter((tag) => typeof tag === 'string' && !(owner && tag === '讨厌'))
            : [];
    }
    function dislikes(qq) {
        const owner = String(qq) === String(ownerId(getConfig()) || '');
        if (owner)
            return false;
        if (personTags(qq).includes('讨厌'))
            return true;
        const s = load();
        const prof = (s.profiles || {})[String(qq)];
        return typeof prof?.affinity === 'number' && prof.affinity < 0;
    }
    return {
        personKey,
        insightsOf,
        setInsights,
        styleOf,
        setStyle,
        profileOf,
        setProfile,
        affinityOf,
        nudgeAffinity,
        setAffinity,
        personTags,
        dislikes,
    };
}
