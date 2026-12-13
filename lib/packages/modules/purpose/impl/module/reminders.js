import { acceptReminders } from "../../../../../src/core/store/migrations/v1-reminders.js";
import { randomUUID } from 'node:crypto';
import { isOn } from "../../../../../src/core/config/state/switch.js";
import { ownerId, personRoom } from "../../../../../src/core/config/owners.js";
import { readJson, writeJson } from "../../../../../src/core/store/index.js";
import { currentTimeLine } from "../../../../../src/chat/reply/context/time-context.js";
import { followUpStatus, greetedToday, pendingSocialText } from "./follow-up.js";
const GRACE_MS = 15 * 60_000;
const RETRY_MS = 5 * 60_000;
const formatTime = (at) => {
    const d = new Date(at);
    const two = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};
function parseTime(raw) {
    const text = String(raw || '')
        .trim()
        .replace('T', ' ');
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text))
        return 0;
    const at = new Date(text.replace(' ', 'T')).getTime();
    return Number.isFinite(at) && formatTime(at) === text ? at : 0;
}
function openList(file, accepts) {
    function save(rows) {
        writeJson(file(), rows);
    }
    function list(now = Date.now()) {
        const raw = readJson(file(), []);
        if (!Array.isArray(raw))
            return [];
        const rows = raw.filter((row) => row &&
            typeof row.id === 'string' &&
            typeof row.note === 'string' &&
            typeof row.owner === 'string' &&
            Number.isFinite(row.at) &&
            Number.isFinite(row.nextAt) &&
            row.expiresAt > now &&
            accepts(row));
        if (rows.length !== raw.length)
            save(rows);
        return rows.sort((a, b) => a.at - b.at);
    }
    function update(id, edit) {
        const rows = list();
        const i = rows.findIndex((row) => row.id === id);
        if (i < 0)
            return false;
        if (!edit(rows[i]))
            rows.splice(i, 1);
        save(rows);
        return true;
    }
    return { list, save, update };
}
export function createReminders({ getConfig, log, hub, purposeDir, channel, intentionSkip, noteSocialDelivery, clean, }) {
    const appointments = openList(() => {
        const file = purposeDir('appointments.json');
        if (channel && !channel.friend && channel.target.platform === 'qq')
            acceptReminders(channel.target.botId, channel.target.id, file);
        return file;
    }, () => true);
    const intentions = openList(() => purposeDir('intentions.json'), (row) => row.purpose === 'greeting' || row.purpose === 'follow-up');
    const owner = () => channel?.target.id || String(ownerId(getConfig()) || '');
    const enabled = () => {
        const cfg = getConfig();
        return (cfg.enabled && !cfg.debug && isOn(cfg.ext?.purpose) && cfg.speakUp?.reminderEnabled === true);
    };
    let busy = false;
    const sending = new Set();
    let checkingAppointments = false;
    let appointmentRevision = 0;
    function makeEntry(value, noteText) {
        const cfg = getConfig();
        if (!cfg.enabled || cfg.debug)
            return { ok: false, message: '插件总开关没开启或正在调试' };
        if (!isOn(cfg.ext?.purpose))
            return { ok: false, message: '目的引擎没开启' };
        if (!cfg.speakUp?.reminderEnabled)
            return { ok: false, message: '预约与计划功能没开启' };
        const at = parseTime(value);
        const note = String(noteText ?? '')
            .trim()
            .slice(0, 500);
        const now = Date.now();
        if (!at)
            return { ok: false, message: '时间格式不对，请使用 yyyy-mm-dd HH:MM' };
        if (at <= now)
            return { ok: false, message: '这个时间已经过去了，请设一个将来的时间' };
        if (!note)
            return { ok: false, message: '请写明事项' };
        return {
            id: randomUUID(),
            owner: owner(),
            at,
            atText: formatTime(at),
            note,
            createdAt: now,
            attempts: 0,
            nextAt: at,
            expiresAt: at + GRACE_MS,
            lastError: '',
        };
    }
    const limit = () => getConfig().speakUp.reminderLimit ?? 5;
    const receipt = (row, label) => ({
        ok: true,
        id: row.id,
        at: row.atText,
        message: `已记下${label}，${row.atText}`,
    });
    function addReminder(value, text, careTopic = '') {
        const row = makeEntry(value, text);
        if ('ok' in row)
            return row;
        const rows = appointments.list();
        const same = rows.find((r) => r.owner === row.owner && r.at === row.at && r.note === row.note);
        if (same)
            return receipt(same, '预约');
        if (rows.length >= limit())
            return { ok: false, message: '你设定的提醒太多了' };
        appointments.save([
            ...rows,
            { ...row, careTopic: String(careTopic).trim().slice(0, 120), careReviewed: false },
        ]);
        return receipt(row, '预约');
    }
    function addIntention(value, text, purpose, completeWhen = '', finishOn = 'topic', expires = '') {
        if (purpose !== 'greeting' && purpose !== 'follow-up')
            return { ok: false, message: '请选择问候或事情跟进' };
        const row = makeEntry(value, text);
        if ('ok' in row)
            return row;
        const rows = intentions.list();
        const same = rows.find((r) => r.owner === row.owner &&
            r.purpose === purpose &&
            (purpose === 'greeting'
                ? r.atText.slice(0, 10) === row.atText.slice(0, 10)
                : r.note === row.note));
        if (same)
            return receipt(same, '待复看的念头');
        if (rows.length >= limit())
            return { ok: false, message: '待复看的念头已达上限' };
        const completion = String(completeWhen || '')
            .trim()
            .slice(0, 180);
        if (finishOn !== 'topic' && finishOn !== 'contact' && finishOn !== 'exchange')
            return { ok: false, message: '无效的完成条件' };
        const deadline = expires ? parseTime(expires) : undefined;
        if (expires && (!deadline || deadline <= row.at))
            return { ok: false, message: '过期时间需晚于复看时间' };
        intentions.save([
            ...rows,
            {
                ...row,
                purpose,
                finishOn,
                deadline,
                expiresAt: deadline ?? row.expiresAt,
                completeWhen: completion,
            },
        ]);
        return receipt(row, '待复看的念头');
    }
    function close(store, id) {
        if (sending.has(id))
            return { ok: false, message: '这条消息已交给平台发送，无法撤销' };
        const ok = store.update(id, () => false);
        return { ok, message: ok ? '已关闭' : '记录不存在或已结束' };
    }
    function satisfied(row, now) {
        if (row.deadline && now >= row.deadline)
            return '计划已过期';
        if (row.finishOn === 'contact' || row.finishOn === 'exchange') {
            const day = new Date(row.at);
            day.setHours(0, 0, 0, 0);
            const recent = (channel?.recent() ?? []).filter((line) => line.at > row.createdAt && line.at >= day.getTime() && line.at <= now);
            if (recent.some((line) => line.role === 'user') &&
                (row.finishOn === 'contact' || recent.some((line) => line.role === 'assistant')))
                return '已自然联系';
        }
        if (row.purpose === 'greeting') {
            return greetedToday(channel?.recent() || [], row.at, now, channel ? 0 : hub.lastOwnerChatAt);
        }
        return channel && followUpStatus(channel.recent(), row.note, row.createdAt, now);
    }
    function current(row, list) {
        return (enabled() &&
            row.owner === owner() &&
            (!channel || channel.available()) &&
            list().some((item) => item.id === row.id));
    }
    async function sendAppointment(row) {
        if (!current(row, appointments.list))
            return false;
        sending.add(row.id);
        const text = '提醒你：' + row.note;
        const delivered = channel
            ? await channel.send(text, true, 'reminder')
            : Boolean((await hub.deliver(personRoom(getConfig(), row.owner), text, { userText: '预约提醒' }))
                ?.sent);
        if (delivered)
            appointmentRevision++;
        return delivered;
    }
    async function review(row) {
        const revision = appointmentRevision;
        if (satisfied(row, Date.now()))
            return true;
        if (!current(row, intentions.list) || channel?.busy())
            return false;
        const skip = intentionSkip(row.purpose === 'greeting', Date.now());
        if (skip) {
            log.info('自主念头已取消：' + skip);
            return true;
        }
        const cfg = getConfig();
        const prompt = `${currentTimeLine(new Date(Date.now()))}\n【系统提醒，不是${cfg.ownerName || '主人'}说的话】你在${formatTime(row.createdAt)}记下了念头「${row.note}」。现在是复看时间。${row.completeWhen ? '这件事的结束条件：' + JSON.stringify(row.completeWhen) + '。' : ''}先看原话之后的私聊：已有结果、已经问过或对方不想谈就保持沉默。普通告别不用追问。值得开口才用 <message> 和 </message> 写一句当前想说的话，否则只回 [沉默]。`;
        const turn = {};
        const room = personRoom(cfg, row.owner);
        let raw;
        if (channel) {
            raw = await channel.generate(prompt, turn);
            if (!raw)
                return revision !== appointmentRevision || Boolean(satisfied(row, Date.now()));
        }
        else {
            const result = await hub.runTurnInChat(room, prompt, {
                noTools: true,
                timeoutMs: 240_000,
                kind: 'reminder',
                suppressDelivery: true,
            });
            if (!result.ok)
                throw new Error(result.error || result.reason || '生成未完成');
            raw = result.raw || '';
        }
        if (revision !== appointmentRevision || satisfied(row, Date.now()))
            return true;
        if (!current(row, intentions.list))
            return false;
        if (intentionSkip(row.purpose === 'greeting', Date.now()))
            return true;
        const text = pendingSocialText(channel?.recent() || [], clean(raw), row.createdAt, Date.now(), channel ? 0 : hub.lastOwnerChatAt);
        if (!text)
            return true;
        sending.add(row.id);
        const delivered = channel
            ? await channel.send(text, false, 'intention', turn)
            : Boolean((await hub.deliver(room, text, { userText: '自主念头', modelReply: true }))?.sent);
        if (delivered)
            noteSocialDelivery();
        return delivered || revision !== appointmentRevision;
    }
    async function attempt(store, row, act) {
        if (row.owner !== owner()) {
            close(store, row.id);
            return;
        }
        let done = false;
        let error = '投递未确认或会话繁忙';
        try {
            done = await act(row);
        }
        catch (cause) {
            error = String(cause?.message || cause);
        }
        const submitted = sending.delete(row.id);
        store.update(row.id, (current) => {
            if (done || getConfig().speakUp?.reminderRetry === false)
                return false;
            if (!enabled() || (channel && !channel.available()))
                return true;
            const now = Date.now();
            if (!current.attempts)
                current.expiresAt = Math.min(current.deadline ?? Infinity, now + GRACE_MS);
            if (now + RETRY_MS >= current.expiresAt)
                return false;
            current.attempts++;
            current.nextAt = now + RETRY_MS;
            current.lastError = error.slice(0, 180);
            return true;
        });
        const source = 'purpose' in row ? '自主念头' : '预约提醒';
        if (done)
            log.info(`${source}已完成：${row.id}（${submitted ? '已送达' : '静默结束'}）`);
        else
            log.warn(`${source}本次未完成：${row.id}（${error}）`);
    }
    async function tickAppointments(now = Date.now()) {
        if (checkingAppointments)
            return true;
        if (!enabled())
            return false;
        const due = appointments.list(now).filter((row) => row.nextAt <= now);
        if (!due.length || (channel && !channel.available()))
            return false;
        checkingAppointments = true;
        try {
            for (const row of due)
                await attempt(appointments, row, sendAppointment);
            return true;
        }
        finally {
            checkingAppointments = false;
        }
    }
    async function tickReminders(now = Date.now()) {
        if (busy || !enabled())
            return false;
        busy = true;
        try {
            const pending = intentions.list(now);
            const open = pending.filter((row) => {
                const resolved = satisfied(row, now);
                if (resolved)
                    log.info(`自主念头已结束：${row.id}（${row.purpose === 'greeting' ? '当天已联系' : resolved}）`);
                return !resolved;
            });
            if (open.length !== pending.length)
                intentions.save(open);
            if (await tickAppointments(now))
                return true;
            const thought = open.find((row) => row.nextAt <= now);
            if (thought) {
                await attempt(intentions, thought, review);
                return true;
            }
            return open.length !== pending.length;
        }
        finally {
            busy = false;
        }
    }
    function claimCare(id) {
        if (!appointments.list().some((row) => row.id === id && !row.careReviewed))
            return false;
        return appointments.update(id, (row) => {
            row.careReviewed = true;
            return true;
        });
    }
    return {
        addReminder,
        addIntention,
        closeReminder: (id) => close(appointments, id),
        closeIntention: (id) => close(intentions, id),
        reminderList: appointments.list,
        intentionList: intentions.list,
        tickReminders,
        tickAppointments,
        claimCare,
    };
}
