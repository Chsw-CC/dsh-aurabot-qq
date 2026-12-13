import { createPurposeScheduler } from "./scheduler.js";
import { assertTarget } from "../../../src/core/pipeline/target.js";
import { defineTool, str } from "../../../src/tools/index.js";
export const name = '主动私聊';
export const usage = '设置主动私聊的节奏，查看机器人积累的观察和候选话题。当天聊过就跳过寒暄，上次搭话未获回复时会等待对方回应。预约提醒按约定时间发送。';
export const version = '1.0.0';
export const description = '像人一样主动找主人搭话：攒素材 → 记观察 → 立目标假设 → 挑一个候选，到点了才来找你。默认开启，显式关闭后不会被默认值覆盖。';
export const tab = 'speakup';
export { config } from "./config.js";
export function apply(ctx, config) {
    const purpose = createPurposeScheduler(ctx, {
        getConfig: () => ctx.root.config,
        hub: ctx.chat,
        log: ctx.logger,
        isMuted: (chatId) => ctx.chat.muted(chatId),
        mood: () => ctx.get('mood'),
        memory: () => ctx.get('memory'),
        use: (id) => ctx.get(id),
        personaText: () => ctx.chat.persona.current(),
    });
    ctx.scheduler.every('预约提醒', '5s', () => purpose.tickAppointments());
    ctx.scheduler.every('主动私聊', '60s', () => purpose.tick());
    const ownerEngine = ({ chat, target }) => {
        if (chat?.kind !== 'private' ||
            target?.type !== 'private' ||
            String(chat.userId) !== target.id ||
            !(ctx.services.get('identity-directory')?.level({
                kind: 'user',
                id: chat.userId,
                platform: target.platform,
                botId: target.botId,
            }) >= 4) ||
            !purpose
                .targets()
                .some((owner) => owner.platform === target.platform &&
                owner.botId === target.botId &&
                owner.id === target.id) ||
            purpose.settings(target)?.enabled !== true)
            return;
        return purpose.select(target);
    };
    ctx.tool((where) => {
        const engine = ownerEngine(where);
        if (!engine || purpose.settings(where.target)?.reminderEnabled !== true)
            return [];
        const { platform, botId } = where.target;
        const bot = ctx.bots.get(botId, platform);
        const self = bot?.selfId;
        const authorized = () => purpose.settings(where.target)?.reminderEnabled === true &&
            self &&
            ctx.bots.get(botId, platform) === bot &&
            bot.selfId === self &&
            ownerEngine(where) === engine;
        return [
            defineTool({
                name: 'purpose_set_reminder',
                description: '主人明确要求按时提醒时，预约一条到点原样投递的私聊提醒。主人只说了自己的安排时，使用 purpose_plan_intention 记录你想关心的事。',
                properties: {
                    at: str('本地时间 yyyy-mm-dd HH:MM'),
                    note: str('主人约定的提醒正文'),
                    careTopic: str('可选：前一晚可顺口关心的事项，普通闹钟省略'),
                },
                required: ['at', 'note'],
                execute: ({ at, note, careTopic }) => authorized()
                    ? engine.addReminder(at, note, typeof careTopic === 'string' ? careTopic : '')
                    : { ok: false, message: '只有主人能预约提醒' },
            }),
            defineTool({
                name: 'purpose_plan_intention',
                description: '你想稍后关心主人时记一个待复看的念头。同日已经打过招呼、原话已有结果、已经问过或主人不愿再谈时，会结束这件事。',
                properties: {
                    at: str('预计复看的本地时间 yyyy-mm-dd HH:MM'),
                    note: str('想关心的具体事项，保留主人原话里的事件和话题'),
                    finishOn: {
                        type: 'string',
                        enum: ['topic', 'contact', 'exchange'],
                        description: '默认按原话题判断。contact 表示计划当天主人已联系即结束，exchange 表示当天双方已交谈即结束。具体事件跟进选 topic。',
                    },
                    expires: str('可选：最晚有效的本地时间 yyyy-mm-dd HH:MM，过期不再发'),
                    completeWhen: str('可选：这件事在什么情况下算结束，例如主人已经说过饭局上的见闻'),
                    purpose: {
                        type: 'string',
                        enum: ['greeting', 'follow-up'],
                        description: '问候或跟进具体事情',
                    },
                },
                required: ['at', 'note', 'purpose'],
                execute: ({ at, note, purpose, completeWhen, finishOn, expires }) => authorized()
                    ? engine.addIntention(at, note, purpose, completeWhen, finishOn, expires)
                    : { ok: false, message: '仅当前主人私聊可记录念头' },
            }),
            defineTool({
                name: 'purpose_close_intention',
                description: '当前私聊自然聊完一件事、主人说出了结果或不再想谈时，结束对应的念头。',
                properties: { id: str('念头 id') },
                required: ['id'],
                execute: ({ id }) => authorized()
                    ? engine.closeIntention(String(id))
                    : { ok: false, message: '当前私聊不可操作' },
            }),
            defineTool({
                name: 'purpose_list_reminders',
                description: '列出当前主人私聊待发的小闹钟。',
                properties: {},
                execute: () => authorized()
                    ? engine.reminders().map(({ id, atText, note }) => ({ id, at: atText, note }))
                    : { ok: false, message: '只有主人能查看小闹钟' },
            }),
            defineTool({
                name: 'purpose_close_reminder',
                description: '按 id 撤销当前私聊的待发小闹钟，按回执告知结果。',
                properties: { id: str('要关闭的小闹钟 id') },
                required: ['id'],
                execute: ({ id }) => {
                    if (!authorized())
                        return { ok: false, message: '只有主人能用小闹钟' };
                    return engine.closeReminder(String(id));
                },
            }),
        ];
    }, [
        'purpose_set_reminder',
        'purpose_plan_intention',
        'purpose_close_intention',
        'purpose_list_reminders',
        'purpose_close_reminder',
    ]);
    (ctx.reminder?.add ?? ctx.prompt)((where) => {
        const engine = ownerEngine(where);
        if (!engine || purpose.settings(where.target)?.reminderEnabled !== true)
            return '';
        const records = [
            ...engine.reminders().map((r) => `- 预约｜${r.id}｜${r.atText}｜${r.note}`),
            ...engine
                .intentions()
                .map((r) => `- 念头｜${r.id}｜${r.atText}｜${r.note}${r.completeWhen ? '｜结束条件：' + r.completeWhen : ''}`),
        ];
        if (!records.length)
            return '';
        return ('【当前私聊的预约与待复看念头】\n' +
            records.join('\n') +
            '\n主人明确取消预约时，调用 purpose_close_reminder 撤销范围内相关预约。不确定要不要取消约定提醒时，问是否保留。' +
            '若主人自然说出了结果、已经聊完或不想再谈，请用 purpose_close_intention 划掉相关念头；对话中逐条核对原话与事项。');
    });
    for (const [path, close] of [
        ['/purpose/reminder/close', purpose.closeReminder],
        ['/purpose/intention/close', purpose.closeIntention],
    ]) {
        ctx.server.post(path, async (req) => {
            const body = await ctx.server.body(req).catch(() => ({}));
            if (body?.target?.type !== 'private')
                return { ok: false, message: '请选择所属的主人私聊' };
            assertTarget(body.target);
            return close(body.id, body.target);
        });
    }
    ctx.server.post('/purpose/fire', async (req) => {
        const body = await ctx.server.body(req);
        if (!body?.target?.selfId)
            return { ok: false, message: '请选择在线机器人和主人' };
        assertTarget(body.target);
        const r = await purpose.fire('手动', body?.target);
        if (!r)
            return { ok: false, message: '没有结果' };
        if (r.outcome === 'select-owner')
            return { ok: false, message: '请选择要联系的主人账号', targets: purpose.targets() };
        if (r.outcome === 'no-owner' || r.outcome === 'unavailable')
            return { ok: false, message: '没有可用的主人私聊连接' };
        if (r.outcome === 'delivery-failed')
            return { ok: false, message: '未确认消息送达' };
        if (r.outcome === 'sent')
            return { ok: true, message: '已经去找你了' };
        if (r.outcome === 'silent')
            return { ok: true, message: '她这轮想了想，决定不说（不硬发）' };
        if (r.outcome === 'muted')
            return { ok: false, message: '主人在私聊里让她闭嘴了' };
        if (r.outcome === 'disabled')
            return { ok: false, message: '主动私聊开关是关的' };
        return { ok: true, message: `这轮结束：${r.outcome}` };
    });
    const panelEngine = (req) => {
        const q = ctx.server.query(req);
        const explicit = ['platform', 'botId', 'id'].some((key) => q[key] !== undefined);
        const target = explicit
            ? { platform: q.platform, botId: q.botId, id: q.id, type: 'private' }
            : undefined;
        if (target)
            assertTarget(target);
        return purpose.select(target);
    };
    ctx.server.get('/purpose/status', (req) => {
        const engine = panelEngine(req);
        return {
            ok: true,
            targets: purpose.targets(),
            status: engine?.status(),
            state: engine?.state(),
        };
    });
    ctx.server.get('/purpose/preview', async (req) => {
        const engine = panelEngine(req);
        return { ok: true, targets: purpose.targets(), preview: engine && (await engine.preview()) };
    });
    (ctx.reminder?.add ?? ctx.prompt)((where) => {
        if (where.chat.kind === 'system')
            return '';
        return (where.target && purpose.select(where.target))?.drivesRule() || '';
    });
    return purpose;
}
