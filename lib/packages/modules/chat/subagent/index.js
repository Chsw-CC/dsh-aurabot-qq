import { recordHarnessSession } from "../session/ownership.js";
import { openHarnessSession } from "../session/reset-guard.js";
import { isOwnerRoom, ownerRoom } from "../../../../src/core/config/owners.js";
export function createSubagent({ systemChatId = (name) => `system:${name}`, dsh, getConfig, agentFor, assertActive, capabilitiesOf, log, getLastOwnerChatAt, }) {
    async function parent() {
        const chat = {
            chatId: systemChatId('ext-subagent-parent'),
            kind: 'system',
            title: '子智能体调度',
        };
        const { agent } = await agentFor(chat);
        return agent;
    }
    const OWNER_ACTIVE_MS = 5 * 60_000;
    function ownerSourceNow() {
        const chatId = ownerRoom(getConfig());
        const last = getLastOwnerChatAt();
        if (chatId && last && Date.now() - last <= OWNER_ACTIVE_MS)
            return { kind: 'owner', chatId };
        return { kind: 'system', reason: 'background' };
    }
    function subagentFor(moduleId) {
        return (name, title, prompt, opts = {}) => runSubagentTurn(name, title, prompt, { ...opts, moduleId, source: ownerSourceNow() });
    }
    async function runSubagentTurn(name, title, prompt, { timeoutMs = 600000, moduleId = '', source = null } = {}) {
        assertActive();
        const caps = typeof capabilitiesOf === 'function' ? capabilitiesOf(moduleId) : [];
        if (!moduleId || !Array.isArray(caps) || !caps.includes('plugin-internals')) {
            throw Object.assign(new Error(`模块「${moduleId || '未声明'}」没有 plugin-internals 能力，不能用子智能体委派（在 package.json 的 aurabot.capabilities 里声明）`), { code: 'CAPABILITY_REQUIRED' });
        }
        const c = getConfig();
        const ownerChat = source && source.kind === 'owner' ? String(source.chatId || '') : '';
        const fromOwner = isOwnerRoom(c, ownerChat);
        const fromBackground = Boolean(source && source.kind === 'system') && c.subagentBackground === true;
        if (!fromOwner && !fromBackground) {
            throw Object.assign(new Error('子智能体委派要主人开口：source 必须是主人私聊，或打开「后台子智能体」开关（没人应答时一律拒绝）'), { code: 'OWNER_REQUIRED' });
        }
        const dshService = (n) => {
            if (typeof dsh.get === 'function') {
                try {
                    return dsh.get(n);
                }
                catch { }
            }
            try {
                return dsh[n];
            }
            catch {
                return null;
            }
        };
        const subagents = dshService('subagents');
        if (!subagents || typeof subagents.startActivation !== 'function') {
            throw Object.assign(new Error('宿主没有 subagents 委派服务（需要较新的 DSH）'), {
                code: 'SUBAGENT_UNAVAILABLE',
            });
        }
        const parentAgentRef = await parent();
        assertActive();
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(new Error(`子智能体超时（${Math.round(timeoutMs / 1000)} 秒）`)), Math.max(5000, Number(timeoutMs) || 600000));
        let activation = null;
        try {
            await openHarnessSession(dsh, async () => {
                activation = await subagents.startActivation({
                    provider: 'spawn',
                    label: String(title || name || '任务').slice(0, 80),
                    request: {
                        prompt: [{ type: 'text', text: String(prompt) }],
                        parent: parentAgentRef,
                        agentPreset: 'aurabot-subagent',
                    },
                    signal: ac.signal,
                    delivery: 'caller',
                });
                if (activation.childId)
                    recordHarnessSession(activation.childId);
            });
            const r = await activation.result;
            if (r && r.error)
                throw new Error(`子智能体执行失败：${r.error}`);
            if (r && typeof r === 'object' && 'stopReason' in r && r.stopReason !== 'completed') {
                throw Object.assign(new Error('子智能体没有正常完成'), { code: 'SUBAGENT_INCOMPLETE' });
            }
            const collect = (v, out = []) => {
                if (v == null || out.length >= 200)
                    return out;
                if (typeof v === 'string') {
                    if (v.trim())
                        out.push(v);
                    return out;
                }
                if (Array.isArray(v)) {
                    if (v.some((block) => block && (block.type === 'tool-call' || block.type === 'tool_use')))
                        return out;
                    for (const x of v)
                        collect(x, out);
                    return out;
                }
                if (typeof v === 'object') {
                    if ('type' in v) {
                        if (v.type === 'text' && typeof v.text === 'string')
                            collect(v.text, out);
                    }
                    else if (typeof v.text === 'string')
                        collect(v.text, out);
                    else
                        for (const k of ['content', 'output', 'summary', 'message', 'result'])
                            if (k in v)
                                collect(v[k], out);
                }
                return out;
            };
            const parts = collect(r);
            if (!parts.length)
                throw Object.assign(new Error('子智能体没有可用的最终文字'), {
                    code: 'SUBAGENT_EMPTY_OUTPUT',
                });
            return parts[parts.length - 1];
        }
        finally {
            clearTimeout(timer);
            if (activation && typeof activation.dispose === 'function')
                activation.dispose().catch(() => { });
        }
    }
    return { subagentFor, runSubagentTurn };
}
