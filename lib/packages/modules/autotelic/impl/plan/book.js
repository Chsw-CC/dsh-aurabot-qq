import { randomUUID } from 'node:crypto';
import { readJson, writeJson } from "../../../../../src/core/store/index.js";
export const TASK_STATUSES = Object.freeze(['active', 'done', 'failed', 'blocked', 'abandoned']);
export const MAX_ACTIVE = 8;
export const MAX_TOTAL = 40;
const nowOf = (o) => (typeof o.now === 'function' ? o.now() : Date.now());
const MAX_SCREEN_VETO = 60;
function normalize(raw) {
    const t = raw && typeof raw === 'object' ? raw : {};
    return {
        tasks: Array.isArray(t.tasks)
            ? t.tasks.filter((x) => x && TASK_STATUSES.includes(x.status))
            : [],
        actions: Array.isArray(t.actions) ? t.actions.filter((n) => Number(n) > 0) : [],
        ticks: Array.isArray(t.ticks) ? t.ticks.slice(-6) : [],
        lastTick: t.lastTick || null,
        screenVetoes: Array.isArray(t.screenVetoes)
            ? t.screenVetoes.filter((x) => x && x.id).slice(-MAX_SCREEN_VETO)
            : [],
    };
}
export function createBook({ file = '', now = () => Date.now(), maxActive = MAX_ACTIVE, maxSteps = 8, actionsPerHour = 12, log, } = {}) {
    let state = normalize(file ? readJson(file, null) : null);
    const save = () => {
        if (file) {
            try {
                writeJson(file, state);
            }
            catch (error) {
                log?.warn?.('账本落盘失败：', error?.message);
            }
        }
    };
    const active = () => state.tasks.filter((t) => t.status === 'active');
    function pruneLedger() {
        const act = active();
        if (act.length > maxActive) {
            for (const t of act.slice(0, act.length - maxActive)) {
                t.status = 'abandoned';
                t.why = `活跃任务超过 ${maxActive} 个，最老的让位`;
                t.updatedAt = nowOf({ now });
                dirty = true;
            }
        }
        let terminal = state.tasks.filter((t) => t.status !== 'active');
        if (state.tasks.length > MAX_TOTAL) {
            terminal.sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));
            const drop = new Set(terminal.slice(0, state.tasks.length - MAX_TOTAL).map((t) => t.id));
            state.tasks = state.tasks.filter((t) => !drop.has(t.id));
        }
    }
    function restartRecovery() {
        for (const t of state.tasks) {
            for (const s of t.steps || []) {
                if (s.status === 'running') {
                    s.status = 'failed';
                    s.why = '重启时还在途，改判失败等重试';
                    dirty = true;
                }
            }
            if ((t.steps || []).some((s) => s.status === 'failed') && t.status === 'active')
                t.note = '有失败步待重试';
        }
    }
    let dirty = false;
    restartRecovery();
    pruneLedger();
    if (dirty)
        save();
    return {
        list() {
            return state.tasks.map((t) => ({ ...t, steps: (t.steps || []).map((s) => ({ ...s })) }));
        },
        activeCount: () => active().length,
        meta: () => ({
            ticks: [...state.ticks],
            lastTick: state.lastTick,
            actions: state.actions.length,
            screenVetoes: state.screenVetoes.length,
        }),
        heartbeat(outcome = '', at = nowOf({ now })) {
            state.ticks = [...state.ticks, { at, outcome }].slice(-6);
            state.lastTick = { at, outcome };
            save();
        },
        actionsInLastHour(at = nowOf({ now })) {
            return state.actions.filter((n) => at - n < 3600_000).length;
        },
        canStartTask(at = nowOf({ now })) {
            if (active().length >= maxActive)
                return { ok: false, why: `活跃任务已满 ${maxActive} 个` };
            if (this.actionsInLastHour(at) >= actionsPerHour)
                return { ok: false, why: `动作预算到顶（${actionsPerHour}/小时）` };
            return { ok: true };
        },
        recordAction(at = nowOf({ now })) {
            state.actions = [...state.actions.filter((n) => at - n < 3600_000), at];
            save();
        },
        addTask({ title, reason, score = 0, todos = [], sourceId = '' }) {
            if (!title || !reason)
                return { ok: false, why: 'title 和 reason 都必填（防拍脑袋）' };
            const gate = this.canStartTask();
            if (!gate.ok)
                return { ok: false, why: gate.why };
            const at = nowOf({ now });
            const task = {
                id: randomUUID().slice(0, 8),
                title: String(title).slice(0, 80),
                reason: String(reason).slice(0, 300),
                score: Number(score) || 0,
                sourceId: String(sourceId || ''),
                status: 'active',
                steps: (todos.length ? todos : [{ desc: '只读了解', level: 'L0' }]).map((x) => ({
                    desc: String(x.desc || x).slice(0, 200),
                    level: x.level || 'L0',
                    status: 'pending',
                    attempts: 0,
                    fingerprint: '',
                    why: '',
                })),
                createdAt: at,
                updatedAt: at,
            };
            state.tasks.push(task);
            pruneLedger();
            save();
            return { ok: true, task: { ...task, steps: task.steps.map((s) => ({ ...s })) } };
        },
        beginStep(taskId) {
            const t = state.tasks.find((x) => x.id === taskId && x.status === 'active');
            if (!t)
                return { ok: false, why: '任务不在进行中' };
            const s = (t.steps || []).find((x) => x.status === 'pending' || (x.status === 'failed' && x.attempts < 2));
            if (!s)
                return { ok: false, why: '没有可开下一步' };
            if ((t.steps || []).filter((x) => x.status !== 'pending').length >= maxSteps)
                return { ok: false, why: `步数到上限 ${maxSteps}` };
            s.status = 'running';
            s.attempts = (s.attempts || 0) + 1;
            s.startedAt = nowOf({ now });
            t.updatedAt = s.startedAt;
            save();
            return { ok: true, step: { ...s } };
        },
        endStep(taskId, { ok = true, why = '', observation = '' } = {}) {
            const t = state.tasks.find((x) => x.id === taskId);
            if (!t)
                return { ok: false, why: '没有这个任务' };
            const s = (t.steps || []).find((x) => x.status === 'running');
            if (!s)
                return { ok: false, why: '没有在途的步' };
            s.status = ok ? 'done' : 'failed';
            s.why = String(why || '').slice(0, 200);
            s.observation = String(observation || '').slice(0, 300);
            t.updatedAt = nowOf({ now });
            if (!ok && s.attempts >= 2) {
                t.status = 'blocked';
                t.why = `同一步失败 ${s.attempts} 次：${s.why}`;
            }
            if (ok && (t.steps || []).every((x) => x.status === 'done'))
                t.status = 'done';
            save();
            return { ok: true, taskStatus: t.status };
        },
        releaseStep(taskId, why = '') {
            const t = state.tasks.find((x) => x.id === taskId);
            if (!t)
                return { ok: false, why: '没有这个任务' };
            const s = (t.steps || []).find((x) => x.status === 'running');
            if (!s)
                return { ok: false, why: '没有在途的步' };
            s.status = 'pending';
            s.attempts = Math.max(0, (s.attempts || 1) - 1);
            s.startedAt = 0;
            s.why = String(why || '').slice(0, 200);
            t.updatedAt = nowOf({ now });
            save();
            return { ok: true };
        },
        guardLoop(taskId, fingerprint) {
            const t = state.tasks.find((x) => x.id === taskId && x.status === 'active');
            if (!t)
                return { looped: false, abandoned: false };
            const fp = String(fingerprint || '');
            t.fingerprints = [...(t.fingerprints || []), fp];
            const hits = t.fingerprints.filter((x) => x === fp).length;
            if (hits >= 2) {
                t.status = 'abandoned';
                t.why = `死循环熔断：同指纹出现 ${hits} 次`;
                t.updatedAt = nowOf({ now });
                save();
                return { looped: true, abandoned: true };
            }
            save();
            return { looped: hits >= 2, abandoned: false };
        },
        close(taskId, status = 'abandoned', why = '') {
            const t = state.tasks.find((x) => x.id === taskId);
            if (!t)
                return { ok: false, why: '没有这个任务' };
            t.status = TASK_STATUSES.includes(status) ? status : 'abandoned';
            t.why = String(why || '').slice(0, 200);
            t.updatedAt = nowOf({ now });
            pruneLedger();
            save();
            return { ok: true };
        },
        screenVeto({ id, why = '', title = '', fp = '' } = {}) {
            const sid = String(id || '');
            if (!sid && !String(fp || ''))
                return { ok: false };
            const at = nowOf({ now });
            const fresh = {
                id: sid,
                fp: String(fp || '').slice(0, 32),
                why: String(why).slice(0, 160),
                title: String(title).slice(0, 80),
                at,
            };
            state.screenVetoes = [
                ...state.screenVetoes.filter((x) => x.id !== sid || (!sid && x.fp === fresh.fp)),
                fresh,
            ].slice(-MAX_SCREEN_VETO);
            save();
            return { ok: true };
        },
        screenVetoes() {
            return state.screenVetoes.map((x) => ({ ...x }));
        },
        screenFingerprintHot(fp, coolMs) {
            const f = String(fp || '');
            if (!f)
                return false;
            const at = nowOf({ now });
            return state.screenVetoes.some((x) => x.fp === f && at - (x.at || 0) < coolMs);
        },
        summary() {
            const by = { active: 0, done: 0, failed: 0, blocked: 0, abandoned: 0 };
            for (const t of state.tasks)
                by[t.status] = (by[t.status] || 0) + 1;
            return {
                ...by,
                total: state.tasks.length,
                actionsLastHour: this.actionsInLastHour(),
                maxActive,
                maxSteps,
                actionsPerHour,
                ...this.meta(),
            };
        },
        save,
    };
}
