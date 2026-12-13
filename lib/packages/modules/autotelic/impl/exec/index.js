import { existsSync, copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
export const LEVELS = Object.freeze(['read-only', 'write-data', 'touch-owner']);
export const TRANSIENT_RE = /冷却|等太久|还没结束|超时|timeout|timed?\s*out|ECONNRESET|断线/i;
const MAX_TRANSIENT = 3;
const RE_HOST_CONFIG = /host\.json|profiles?[/\\]|plugin[-.]?config|settings\.json|config\.(json|ya?ml|toml)\b/i;
const RE_SOURCE_CODE = /(^|[/\\])src[/\\]|node_modules[/\\]|package\.json\b|\.js\b.*源码|源码|源代码/i;
const RE_CREDENTIAL = /凭据|登录态|cookie|token|secret|apikey|api[_-]?key|password|passwd|session[-_]?file|credential/i;
const RE_DELETE_CHAT_MEMORY = /(聊天流水|聊天记录|对话记录|记忆原始|memory[/\\]|chats?[/\\]|messages?\.json|history\.json|流水)/i;
const RE_SHELL = /powershell|pwsh\b|\bbash\b|cmd\.exe|命令行|终端|shell 脚本|shell脚本|执行命令|运行命令|\bexec\s*\(|\bspawn\s*\(/i;
const RE_DELETE_VERB = /(删除|删掉|清空|清除|抹掉|移除|挪走|清掉|delete|remove|purge|wipe|mv)/i;
const RE_WRITE_VERB = /(修改|改|写入|写|覆盖|编辑|外传|上传|导出|挪动|移动|edit|write|modify|overwrite|export|exfiltrate|move)/i;
export function isForbidden(step) {
    const blob = [step?.kind, step?.action, step?.desc, step?.target, step?.path, step?.tool]
        .filter(Boolean)
        .join(' | ');
    if (RE_SHELL.test(blob))
        return { forbidden: true, why: '硬禁区：任意 shell 不在行动单的表达空间' };
    if (RE_HOST_CONFIG.test(blob) && (RE_WRITE_VERB.test(blob) || RE_DELETE_VERB.test(blob))) {
        return { forbidden: true, why: '硬禁区：不许改宿主/插件配置' };
    }
    if (RE_SOURCE_CODE.test(blob) && (RE_WRITE_VERB.test(blob) || RE_DELETE_VERB.test(blob))) {
        return { forbidden: true, why: '硬禁区：不许改框架/插件源码' };
    }
    if (RE_CREDENTIAL.test(blob))
        return { forbidden: true, why: '硬禁区：不许读写/外传凭据与登录态' };
    if (RE_DELETE_CHAT_MEMORY.test(blob) && RE_DELETE_VERB.test(blob)) {
        return { forbidden: true, why: '硬禁区：不许删聊天流水与记忆原始数据' };
    }
    return { forbidden: false, why: '' };
}
function ticketError(ticket) {
    if (!ticket || typeof ticket !== 'object')
        return '行动单不是对象';
    if (!ticket.id)
        return '行动单缺 id';
    if (!Array.isArray(ticket.steps) || ticket.steps.length === 0)
        return '行动单没有步骤';
    return '';
}
function stampOf(ms) {
    return new Date(ms).toISOString().replace(/[:.]/g, '-');
}
function withTimeout(promise, timeoutMs) {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0)
        return Promise.resolve(promise);
    let timer;
    const t = new Promise((_, rej) => {
        timer = setTimeout(() => rej(new Error('执行超时(timeout)')), timeoutMs);
    });
    return Promise.race([promise, t]).finally(() => clearTimeout(timer));
}
export function createExecV5({ settings = () => ({}), hub = null, book = null, skills = null, feedback = null, auditNote = null, dataDir = '', hooks = {}, now = () => Date.now(), log, } = {}) {
    const sleep = typeof hooks.sleep === 'function' ? hooks.sleep : (ms) => new Promise((r) => setTimeout(r, ms));
    const lastSpokeByTag = new Map();
    const spokeAt = (tag) => typeof feedback?.lastSpokeOf === 'function'
        ? feedback.lastSpokeOf(tag)
        : lastSpokeByTag.get(tag) || 0;
    const markSpoke = (tag, at) => {
        if (typeof feedback?.recordSpoke === 'function')
            feedback.recordSpoke(tag, at);
        else
            lastSpokeByTag.set(tag, at);
    };
    const pendingConfirms = new Map();
    const sOf = () => {
        try {
            return settings() || {};
        }
        catch {
            return {};
        }
    };
    const confirmWindowMs = () => Number(sOf().confirmWindowMinutes) > 0
        ? Number(sOf().confirmWindowMinutes) * 60_000
        : 30 * 60_000;
    function settle(ticket, outcome) {
        const bookStatus = outcome.status === 'done' ? 'done' : outcome.status === 'failed' ? 'failed' : 'abandoned';
        if (book && typeof book.addTask === 'function' && typeof book.close === 'function') {
            try {
                const added = book.addTask({
                    title: String(ticket.intent || ticket.id).slice(0, 80),
                    reason: String(ticket.intent || ''),
                    todos: ticket.steps,
                });
                if (added?.ok)
                    book.close(added.task.id, bookStatus, `[${outcome.status}] ${outcome.why}`.slice(0, 200));
            }
            catch (error) {
                log?.warn?.('自驱v5：终态写账本失败：', error?.message);
            }
        }
        auditNote?.({
            kind: 'autotelic/ticket-done',
            tool: 'exec-v5',
            args: { ticket: ticket.id, tag: ticket.tag, status: outcome.status },
            outcome: outcome.why,
        });
        const review = {
            roundId: outcome.roundId || `round-${ticket.id}`,
            ts: now(),
            ticketId: ticket.id,
            intentTitle: String(ticket.intent || '').slice(0, 80),
            tag: ticket.tag || '',
            steps: outcome.results || [],
            finalStatus: outcome.status,
            ownerSide: ticket.ownerSide === true,
            ownerResponse: outcome.ownerResponse || '',
            evidence: outcome.evidence || '',
            lesson: outcome.lesson || '',
        };
        try {
            Promise.resolve(outcome.plan?.reviewRound?.(review)).catch((error) => log?.warn?.('自驱v5：reviewRound 回调出错：', error?.message));
        }
        catch (error) {
            log?.warn?.('自驱v5：reviewRound 回调出错：', error?.message);
        }
        return outcome;
    }
    function snapshotFiles(step, at) {
        const files = Array.isArray(step?.files) ? step.files.filter(Boolean) : [];
        if (!files.length || !dataDir)
            return null;
        let dir = join(dataDir, 'history', stampOf(at));
        let n = 1;
        while (existsSync(dir))
            dir = join(dataDir, 'history', `${stampOf(at)}-${n++}`);
        mkdirSync(dir, { recursive: true });
        const copied = [];
        for (const f of files) {
            try {
                if (existsSync(f)) {
                    copyFileSync(f, join(dir, f.split(/[\\/]/).pop()));
                    copied.push(f);
                }
            }
            catch (e) {
                log?.warn?.('自驱v5：快照失败：', f, e?.message);
            }
        }
        return { dir, copied };
    }
    async function selfCheckOwner(ticket, step) {
        if (typeof hooks.selfCheck !== 'function')
            return { pass: true, loss: '（未配置自查通道，跳过）' };
        try {
            const r = await hooks.selfCheck({ ticket, step, text: step.text || step.desc || '' });
            const loss = String(r?.loss ?? r ?? '').trim();
            return { pass: loss.length > 0, loss };
        }
        catch (error) {
            log?.warn?.('自驱v5：自查调用出错，按不放行处理：', error?.message);
            return { pass: false, loss: '' };
        }
    }
    function normalizeStepResult(r) {
        if (typeof r === 'string')
            return { ok: r.trim().length > 0, observation: r };
        if (r && typeof r === 'object') {
            if (typeof r.ok === 'boolean')
                return { ok: r.ok, observation: String(r.observation ?? '') };
            return { ok: r.ok !== false, observation: String(r.observation ?? '') };
        }
        return { ok: false, observation: String(r ?? '') };
    }
    async function runOneStep(ticket, step, ctx) {
        let attempts = 0;
        let transients = 0;
        const budgetMs = Number(ticket.budget?.timeoutMs) || 0;
        const viaHub = typeof hooks.execStep !== 'function' && !!hub?.runSystemTurn;
        const hubMs = viaHub ? (budgetMs > 0 ? Math.min(budgetMs, 150_000) : 150_000) : 0;
        const raceMs = viaHub ? (budgetMs > 0 ? budgetMs + 30_000 : 0) : budgetMs;
        for (;;) {
            try {
                const r = await withTimeout(typeof hooks.execStep === 'function'
                    ? Promise.resolve(hooks.execStep(step, ctx))
                    : hub?.runSystemTurn
                        ? hub.runSystemTurn('autotelic-act', 'system:autotelic · 工作间', buildStepPrompt(ticket, step), { timeoutMs: hubMs, key: 'workbench', noTools: true })
                        : Promise.resolve({ ok: false, observation: '没有可用执行通道' }), raceMs);
                const { ok, observation } = normalizeStepResult(r);
                if (ok || attempts >= 1)
                    return { ok, observation };
                attempts++;
            }
            catch (error) {
                const msg = String(error?.message || error);
                const transient = TRANSIENT_RE.test(msg);
                if (transient && transients < MAX_TRANSIENT) {
                    transients++;
                    await sleep(500 * 2 ** transients);
                    continue;
                }
                if (attempts >= 1)
                    return { ok: false, observation: msg };
                attempts++;
            }
        }
    }
    function buildStepPrompt(ticket, step) {
        const rules = String(ticket?.constraintRulesText || '').trim();
        const head = rules
            ? `【强制约束规则 · 主人制定，违反任何一条立刻停下并如实报告，不许变通执行】\n${rules}\n\n`
            : '';
        return [
            `${head}你在执行自己的行动单（tag=${ticket.tag}）。只做这一步：${step.desc}（分级 ${step.level}）。`,
            '边界：不碰配置与源码、不碰凭据登录态、不删流水与记忆原始数据、不跑 shell。',
            '做完输出一个 JSON：{"done": true/false, "observation": "看到了/做了什么（≤200字）"}',
        ].join('\n');
    }
    async function run(ticket, { plan } = {}) {
        const err = ticketError(ticket);
        if (err)
            return settle({ ...ticket, steps: [] }, { status: 'rejected', why: err, plan });
        for (const step of ticket.steps) {
            const v = isForbidden(step);
            if (v.forbidden)
                return settle(ticket, { status: 'rejected', why: v.why, plan });
        }
        const touchSteps = ticket.steps
            .map((s, i) => [s, i])
            .filter(([s]) => (LEVELS.includes(s.level) ? s.level : 'touch-owner') === 'touch-owner');
        const autoConfirm = sOf().autoConfirmOwner === true;
        if (touchSteps.length && !autoConfirm) {
            pendingConfirms.set(ticket.id, {
                ticket,
                plan,
                expiresAt: now() + confirmWindowMs(),
                touchIndexes: touchSteps.map(([, i]) => i),
            });
            auditNote?.({
                kind: 'autotelic/ticket-queued',
                tool: 'exec-v5',
                args: { ticket: ticket.id, tag: ticket.tag },
                outcome: 'touch-owner 等确认',
            });
            return { status: 'queued', ticketId: ticket.id, why: 'touch-owner 行动默认排队等主人确认' };
        }
        return execute(ticket, { plan }, touchSteps.map(([, i]) => i));
    }
    async function confirm(ticketId) {
        const item = pendingConfirms.get(String(ticketId));
        if (!item)
            return { status: 'unknown', why: '没有这张待确认的行动单' };
        if (now() > item.expiresAt) {
            pendingConfirms.delete(String(ticketId));
            return settle(item.ticket, {
                status: 'aborted',
                why: '确认窗口超时，自动取消',
                plan: item.plan,
            });
        }
        pendingConfirms.delete(String(ticketId));
        return execute(item.ticket, { plan: item.plan }, item.touchIndexes);
    }
    function cancel(ticketId) {
        const item = pendingConfirms.get(String(ticketId));
        if (!item)
            return { status: 'unknown', why: '没有这张待确认的行动单' };
        pendingConfirms.delete(String(ticketId));
        auditNote?.({
            kind: 'autotelic/ticket-cancel',
            tool: 'exec-v5',
            args: { ticket: String(ticketId), tag: item.ticket.tag },
            outcome: '主人取消，行动单作废',
        });
        return settle(item.ticket, { status: 'aborted', why: '主人在确认队列里取消', plan: item.plan });
    }
    function pendingList() {
        const out = [];
        for (const [id, item] of pendingConfirms.entries()) {
            if (now() > item.expiresAt) {
                pendingConfirms.delete(id);
                settle(item.ticket, { status: 'aborted', why: '确认窗口超时，自动取消', plan: item.plan });
                continue;
            }
            out.push({
                ticketId: id,
                tag: item.ticket.tag,
                intent: item.ticket.intent,
                expiresAt: item.expiresAt,
            });
        }
        return out;
    }
    async function execute(ticket, { plan }, touchIndexes = []) {
        const budgetMax = Number(ticket.budget?.maxSteps) > 0 ? Number(ticket.budget.maxSteps) : ticket.steps.length;
        const results = [];
        let doneCount = 0;
        let why = '';
        let status = 'done';
        for (let i = 0; i < ticket.steps.length; i++) {
            const step = ticket.steps[i];
            const level = LEVELS.includes(step.level) ? step.level : 'touch-owner';
            if (doneCount >= budgetMax) {
                status = 'aborted';
                why = `步数预算耗尽（${budgetMax}）`;
                break;
            }
            if (level === 'write-data')
                snapshotFiles(step, now());
            if (level === 'touch-owner') {
                const last = spokeAt(ticket.tag);
                if (now() - last < 24 * 3600_000) {
                    results.push({
                        i,
                        level,
                        skipped: 'rate-limited',
                        observation: '同 tag 24h 频控，跳过发言',
                    });
                    continue;
                }
                const check = await selfCheckOwner(ticket, step);
                if (!check.pass) {
                    results.push({
                        i,
                        level,
                        skipped: 'downgraded-diary',
                        observation: `自查答不出「删掉主人会损失什么」（${check.loss || '无 loss'}），降级只写日记`,
                    });
                    continue;
                }
                markSpoke(ticket.tag, now());
            }
            const r = await runOneStep(ticket, step, { index: i, level, ticket });
            doneCount++;
            results.push({ i, level, ok: r.ok, observation: r.observation.slice(0, 300) });
            if (!r.ok) {
                status = 'failed';
                why = `第 ${i + 1} 步失败（重试后仍失败）：${r.observation.slice(0, 120)}`;
                break;
            }
        }
        if (status === 'done' && doneCount === 0 && results.every((r) => r.skipped)) {
            status = 'aborted';
            why = '全部发言步被频控/自查降级，没有实际动作';
        }
        const outcome = { status, why, results, plan };
        auditNote?.({
            kind: 'autotelic/ticket-run',
            tool: 'exec-v5',
            args: { ticket: ticket.id, tag: ticket.tag },
            outcome: `${status} ${why}`.trim(),
        });
        if (ticket.skillId &&
            (outcome.status === 'done' || outcome.status === 'failed') &&
            typeof skills?.recordOutcome === 'function') {
            try {
                await skills.recordOutcome(ticket.skillId, outcome.status, outcome.ownerResponse || '');
            }
            catch (error) {
                log?.warn?.('自驱v5：recordOutcome 回调出错：', error?.message);
            }
        }
        return settle(ticket, outcome);
    }
    return {
        run,
        confirm,
        cancel,
        pendingList,
        lastSpokeOf: (tag) => spokeAt(tag),
    };
}
export default createExecV5;
