import { chatSettingsKey, withRoomGroup } from "../room-settings.js";
import { isChannelId } from "../../../core/bot/id.js";
import { isDeepStrictEqual } from 'node:util';
import { listMembership } from "../../inbound/filter/global-access.js";
import { groupResponseMode, GROUP_RESPONSE_LABELS } from "./access.js";
import { DEFAULT_GROUP_POLICY, policyFor, inQuietHours } from "./group.js";
const switches = ['proactive', 'engaged', 'passive_memory'];
export const isGroupSettingsId = (id) => isChannelId(id) && id !== 'all';
const keys = new Set(['action', 'group_id', ...switches, 'mode']);
export function groupSettingsKey(platform, id) {
    return chatSettingsKey({ platform, type: 'group', id });
}
function groupPolicy(cfg, platform, id) {
    const override = {
        ...cfg.group?.overrides?.[id],
        ...cfg.chatRooms?.[groupSettingsKey(platform, id)]?.group,
    };
    return { override, policy: policyFor(cfg.group, { [id]: override }, id) };
}
export function readSettings(cfg, id, platform, pausedUntil, botId = '') {
    const { override, policy } = groupPolicy(cfg, platform, id);
    const listed = (cfg.memory?.passiveGroups || []).includes(id);
    const whitelisted = listMembership(cfg.inboundAccess, { platform, id: botId }, { type: 'group', channelId: id, userId: '' }) === 'whitelisted';
    const state = {
        group_id: id,
        chat_whitelisted: whitelisted,
        response_mode: groupResponseMode(cfg, id, { platform, botId }),
        follows_defaults: !Object.keys(DEFAULT_GROUP_POLICY).some((field) => Object.hasOwn(override, field)),
        reply_paused: pausedUntil === 0 || pausedUntil > Date.now(),
        overrides: {
            proactive: override.proactiveEnabled ?? null,
            engaged: override.engagedEnabled ?? null,
        },
        proactive: policy.proactiveEnabled !== false && policy.interjectChance > 0,
        engaged: typeof policy.engagedEnabled === 'boolean'
            ? policy.engagedEnabled
            : policy.interjectChance > 0,
        interject_chance: policy.interjectChance,
        passive_memory: listed,
        memory_enabled: cfg.memory?.enabled === true,
        memory_scope: whitelisted ? 'whitelist' : listed ? 'passive' : 'none',
        proactive_max_per_hour: policy.maxPerHour,
        proactive_cooldown_seconds: policy.cooldownSec,
        engaged_max: policy.engagedMax,
        quiet_hours: policy.quietHours,
        in_quiet_hours: inQuietHours(new Date().getHours(), policy.quietHours),
    };
    state.can_reply_by_settings =
        state.response_mode === 'chat' && cfg.enabled === true && !cfg.debug && !state.reply_paused;
    const on = (value) => (value ? '开' : '关');
    const lines = [
        `群 ${id}（接话设置：${state.follows_defaults ? '跟随全局' : '此群单独设置'}）`,
        `群响应模式：${GROUP_RESPONSE_LABELS[state.response_mode]}；聊天白名单：${whitelisted ? '在' : '不在'}`,
        `被叫到时：${state.can_reply_by_settings ? '按原规则回复' : 'AI 不回复'}`,
        `主动加入话题：${on(state.proactive)}；基础概率 ${Math.round(state.interject_chance * 100)}%，每小时最多 ${policy.maxPerHour} 次，间隔至少 ${policy.cooldownSec} 秒`,
        `窗口内接话：${on(state.engaged)}（沿同一段对话最多连续 ${policy.engagedMax} 次）`,
        `旁听名单：${listed ? '已加入' : '未加入'}；记忆开关：${on(state.memory_enabled)}`,
        `静默时段：${policy.quietHours[0] === policy.quietHours[1] ? '未设置' : policy.quietHours.map((h) => String(h).padStart(2, '0') + ':00').join('–')}`,
    ];
    const notices = [];
    if (state.response_mode === 'modules')
        notices.push('仅模块：@、叫名字、窗口接话和主动插话都不触发 AI；模块仍按各自开关和权限工作。记忆与定时推送另按原设置。');
    if (!whitelisted)
        notices.push('未列入群白名单；此群的入站消息会被忽略。');
    else
        notices.push('白名单群的记忆另按原有设置处理，移出旁听名单不等于停止记录。');
    if (!cfg.enabled)
        notices.push('总开关已关闭：不会回复，也不新增旁听记录。');
    else if (cfg.debug)
        notices.push('调试模式：不发消息，也不新增旁听记录。');
    if (state.reply_paused)
        notices.push('这个群已暂停聊天；在该群发 /active 恢复。修改接话开关不会解除暂停。');
    if (state.proactive && policy.maxPerHour === 0)
        notices.push('每小时插话上限为 0，主动加入仍不会发生。');
    if (state.engaged && policy.engagedMax === 0)
        notices.push('连续接话次数为 0，窗口内仍不会接话。');
    if (state.response_mode === 'chat' && (state.proactive || state.engaged) && state.in_quiet_hours)
        notices.push('当前处于静默时段，不主动加入或窗口接话；被叫到另按原规则处理。');
    if (listed && !whitelisted) {
        if (!cfg.memory?.enabled)
            notices.push('记忆开关已关闭，不会新增旁听记录。');
        else
            notices.push('旁听设置已保存，此群放行前不会收到新的聊天内容。');
    }
    if (!listed && !whitelisted)
        notices.push('没有额外旁听；已有记忆不删除。');
    state.notices = notices;
    return { state, message: [...lines, ...notices].join('\n') };
}
export function planGroupSettings(cfg, args, platform) {
    if (!platform)
        return { ok: false, message: '无法定位当前平台，未修改设置。' };
    if (!args ||
        typeof args !== 'object' ||
        Array.isArray(args) ||
        Object.keys(args).some((k) => !keys.has(k)))
        return { ok: false, message: '只能查看或修改指定群的接话和旁听设置；未修改设置。' };
    const id = typeof args.group_id === 'string' ? args.group_id.trim() : '';
    if (!isGroupSettingsId(id))
        return { ok: false, message: '请明确提供一个群 ID，不要填群名或多个 ID；未修改设置。' };
    if (!['get', 'set', 'reset'].includes(args.action))
        return { ok: false, message: '请说明要查看、修改还是恢复默认；未修改设置。' };
    const hasMode = Object.hasOwn(args, 'mode');
    if (hasMode &&
        (args.action !== 'set' ||
            typeof args.mode !== 'string' ||
            !Object.hasOwn(GROUP_RESPONSE_LABELS, args.mode)))
        return {
            ok: false,
            message: '群响应模式请选择：不响应群消息、仅模块、允许 AI 聊天。未修改设置。',
        };
    const supplied = switches.filter((k) => Object.hasOwn(args, k));
    if (supplied.some((k) => typeof args[k] !== 'boolean') ||
        (args.action !== 'set' && supplied.length) ||
        (args.action === 'set' && !supplied.length && !hasMode))
        return {
            ok: false,
            message: '请明确要打开或关闭哪一项；查看和恢复默认不能同时修改开关。未修改设置。',
        };
    if (args.action === 'get')
        return { ok: true, id, next: cfg, changed: false };
    let next = { ...cfg };
    if (args.action === 'reset' || supplied.some((k) => k !== 'passive_memory')) {
        const key = groupSettingsKey(platform, id);
        const entry = { ...cfg.chatRooms?.[key]?.group };
        if (args.action === 'reset') {
            for (const field of Object.keys(DEFAULT_GROUP_POLICY))
                delete entry[field];
        }
        else {
            const { policy } = groupPolicy(cfg, platform, id);
            if (Object.hasOwn(args, 'proactive')) {
                entry.proactiveEnabled = args.proactive;
                if (args.proactive && !(policy.interjectChance > 0)) {
                    entry.interjectChance =
                        cfg.group?.interjectChance > 0
                            ? cfg.group.interjectChance
                            : DEFAULT_GROUP_POLICY.interjectChance;
                    if (!Object.hasOwn(args, 'engaged') && typeof policy.engagedEnabled !== 'boolean')
                        entry.engagedEnabled = false;
                }
            }
            if (Object.hasOwn(args, 'engaged'))
                entry.engagedEnabled = args.engaged;
        }
        next = withRoomGroup(next, key, entry);
    }
    if (Object.hasOwn(args, 'passive_memory')) {
        const list = cfg.memory?.passiveGroups || [];
        const passiveGroups = args.passive_memory
            ? [...new Set([...list, id])]
            : list.filter((x) => x !== id);
        next.memory = { ...cfg.memory, passiveGroups };
    }
    if (hasMode) {
        const restricted = cfg.group?.moduleOnlyGroups || [];
        const disabled = cfg.group?.disabledGroups || [];
        next.group = {
            ...(next.group || cfg.group),
            disabledGroups: args.mode === 'off' ? [...new Set([...disabled, id])] : disabled.filter((x) => x !== id),
            moduleOnlyGroups: args.mode === 'chat'
                ? restricted.filter((x) => x !== id)
                : args.mode === 'modules'
                    ? [...new Set([...restricted, id])]
                    : restricted,
        };
    }
    return { ok: true, id, next, changed: !isDeepStrictEqual(next, cfg) };
}
