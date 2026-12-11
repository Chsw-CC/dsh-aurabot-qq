import { createPurposeScheduler } from './scheduler.ts'
import { assertTarget } from '../../../src/core/pipeline/target.ts'
import { defineTool, str } from '../../../src/tools/index.ts'

export const name = '主动私聊'
export const usage = '设置主动私聊的节奏，查看机器人积累的观察和候选话题。机器人会按计划联系主人。'

export const version = '1.0.0'

export const description =
  '像人一样主动找主人搭话：攒素材 → 记观察 → 立目标假设 → 挑一个候选，到点了才来找你。默认开启，显式关闭后不会被默认值覆盖。'

export const tab = 'speakup'

export { config } from './config.ts'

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
  })
  ctx.setInterval(() => purpose.tick(), 60_000, '主动私聊')
  const ownerEngine = ({ chat, target }) => {
    if (
      chat?.kind !== 'private' ||
      target?.type !== 'private' ||
      String(chat.userId) !== target.id ||
      !(
        ctx.services.get('identity-directory')?.level({
          kind: 'user',
          id: chat.userId,
          platform: target.platform,
          botId: target.botId,
        }) >= 4
      ) ||
      purpose.settings(target)?.enabled !== true
    )
      return
    return purpose.select(target)
  }
  ctx.tool(
    (where) => {
      const engine = ownerEngine(where)
      if (!engine || purpose.settings(where.target)?.reminderEnabled !== true) return []
      const { platform, botId } = where.target
      const bot = ctx.bots.get(botId, platform)
      const self = bot?.selfId
      const authorized = () =>
        purpose.settings(where.target)?.reminderEnabled === true &&
        self &&
        ctx.bots.get(botId, platform) === bot &&
        bot.selfId === self &&
        ownerEngine(where) === engine
      return [
        defineTool({
          name: 'purpose_set_reminder',
          description:
            '预约 AuraBot 主人私聊小闹钟（与 DSH schedule_* 区分）。到点发 note；仅自行决定是否搭话时选 wake。',
          properties: {
            at: str('本地时间 yyyy-mm-dd HH:MM'),
            note: str('到点发送的提醒正文'),
            delivery: str('fixed 明确预约（默认）；wake 自主跟进'),
            purpose: str(
              'wake 的目的：greeting 表示在当天尚未聊过时问候；follow-up 表示跟进未解答的问题。',
            ),
            careTopic: str('可选：前一晚可顺口关心的事项，普通闹钟省略'),
          },
          required: ['at', 'note'],
          execute: ({ at, note, delivery, careTopic, purpose }) => {
            if (!authorized()) return { ok: false, message: '只有主人能用小闹钟' }
            return engine.addReminder(
              at,
              note,
              delivery === 'wake' ? 'wake' : 'fixed',
              typeof careTopic === 'string' ? careTopic : '',
              purpose === 'greeting' || purpose === 'follow-up' ? purpose : undefined,
            )
          },
        }),
        defineTool({
          name: 'purpose_list_reminders',
          description: '列出当前主人私聊待发的小闹钟。',
          properties: {},
          execute: () =>
            authorized()
              ? engine.reminders().map(({ id, atText, note }) => ({ id, at: atText, note }))
              : { ok: false, message: '只有主人能查看小闹钟' },
        }),
        defineTool({
          name: 'purpose_close_reminder',
          description: '按 id 撤销当前私聊的待发小闹钟，按回执告知结果。',
          properties: { id: str('要关闭的小闹钟 id') },
          required: ['id'],
          execute: ({ id }) => {
            if (!authorized()) return { ok: false, message: '只有主人能用小闹钟' }
            return engine.closeReminder(id)
          },
        }),
      ]
    },
    ['purpose_set_reminder', 'purpose_list_reminders', 'purpose_close_reminder'],
  )
  ;(ctx.reminder?.add ?? ctx.prompt)((where) => {
    const engine = ownerEngine(where)
    if (!engine || purpose.settings(where.target)?.reminderEnabled !== true) return ''
    const list = engine.reminders()
    if (!list.length) return ''
    const pending = list
      .map(
        (r) =>
          `- ${r.id}｜${r.atText}｜${r.delivery === 'fixed' ? '约定提醒' : '自主跟进'}｜${r.note}`,
      )
      .join('\n')
    return (
      '【本次私聊待发提醒】\n' +
      pending +
      '\n以主人最新意愿为准。主人取消事项或明确要求某时段别提某话题时，调用 purpose_close_reminder 撤销范围内相关预约，保留其他提醒。' +
      '如果只是表达紧张、心情不好，可以略去额外关心；不确定要不要取消约定提醒时，先体谅对方，再问是否保留。工具确认成功后才说已取消。'
    )
  })
  ctx.server.post('/purpose/reminder/close', async (req) => {
    const body = await ctx.server.body(req).catch(() => ({}))
    if (!body?.target || body.target.type !== 'private')
      return { ok: false, message: '请选择提醒所属的主人私聊' }
    assertTarget(body.target)
    return purpose.closeReminder(body.id, body.target)
  })
  ctx.server.post('/purpose/fire', async (req) => {
    const body = await ctx.server.body(req)
    if (!body?.target?.selfId) return { ok: false, message: '请选择在线机器人和主人' }
    assertTarget(body.target)
    const r = await purpose.fire('手动', body?.target)
    if (!r) return { ok: false, message: '没有结果' }
    if (r.outcome === 'select-owner')
      return { ok: false, message: '请选择要联系的主人账号', targets: purpose.targets() }
    if (r.outcome === 'no-owner' || r.outcome === 'unavailable')
      return { ok: false, message: '没有可用的主人私聊连接' }
    if (r.outcome === 'delivery-failed') return { ok: false, message: '未确认消息送达' }
    if (r.outcome === 'sent') return { ok: true, message: '已经去找你了' }
    if (r.outcome === 'silent') return { ok: true, message: '她这轮想了想，决定不说（不硬发）' }
    if (r.outcome === 'muted') return { ok: false, message: '主人在私聊里让她闭嘴了' }
    if (r.outcome === 'disabled') return { ok: false, message: '主动私聊开关是关的' }
    return { ok: true, message: `这轮结束：${r.outcome}` }
  })
  const panelEngine = (req) => {
    const q = ctx.server.query(req)
    const explicit = ['platform', 'botId', 'id'].some((key) => q[key] !== undefined)
    const target = explicit
      ? { platform: q.platform, botId: q.botId, id: q.id, type: 'private' as const }
      : undefined
    if (target) assertTarget(target)
    return purpose.select(target)
  }
  ctx.server.get('/purpose/status', (req) => {
    const engine = panelEngine(req)
    return {
      ok: true,
      targets: purpose.targets(),
      status: engine?.status(),
      state: engine?.state(),
    }
  })
  ctx.server.get('/purpose/preview', async (req) => {
    const engine = panelEngine(req)
    return { ok: true, targets: purpose.targets(), preview: engine && (await engine.preview()) }
  })
  ;(ctx.reminder?.add ?? ctx.prompt)((where) => {
    if (where.chat.kind === 'system') return ''
    return (where.target && purpose.select(where.target))?.drivesRule() || ''
  })
  return purpose
}
