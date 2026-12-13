import { isChatId as id, isChannelId } from "../../../core/bot/id.js";
export function normalizeMemberFilter(value) {
    const seen = new Set();
    const rules = [];
    for (const r of Array.isArray(value?.rules) ? value.rules : []) {
        if (!r ||
            !id(r.userId) ||
            seen.has(r.userId) ||
            !['all', 'groups'].includes(r.scope) ||
            !Array.isArray(r.groups) ||
            !r.groups.every(isChannelId))
            continue;
        seen.add(r.userId);
        rules.push({ userId: r.userId, scope: r.scope, groups: [...new Set(r.groups)].slice(0, 100) });
        if (rules.length === 100)
            break;
    }
    return { enabled: value?.enabled !== false, rules };
}
