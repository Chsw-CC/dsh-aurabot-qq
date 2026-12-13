import { matchesPluginFilter } from '../../../src/core/module/filter.ts'
import { createHash } from 'node:crypto'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import type { Target } from '../../../src/types/core/target.ts'
import type { ToolContext, ToolSpec } from '../../sdk/types/commands.js'
import type { SubscriptionFeature, SubscriptionSource } from '../../sdk/types/context.js'

type Address = Target & { selfId: string }
type Receiver = Address & { binding?: string }
export type Report = {
  at: number
  ids: string[]
  room: string
  plugin: string
  feature: string
  name: string
  ref?: string
}
const lifetime = 30 * 86400000
const maxReports = 5000
const fail = (message: string) => ({ ok: false, message })
const clean = (s: string) => s.replace(/[\r\n\t]/g, ' ').slice(0, 120)
const reference = (room: string, plugin: string, feature: string, binding?: string) =>
  binding
    ? createHash('sha256')
        .update(JSON.stringify([room, plugin, feature, binding]))
        .digest('hex')
        .slice(0, 24)
    : undefined

export function registerRecords(
  ctx: PluginContext,
  sources: Map<string, SubscriptionSource>,
  store: { data: Record<string, Report[]>; save(): void },
  key: (t: Address) => string,
  listed: (ctx: PluginContext, t: Address) => boolean,
  features: (source: SubscriptionSource, id?: string) => Promise<SubscriptionFeature[]>,
  receivers: (source: SubscriptionSource, entry: SubscriptionFeature) => Promise<Receiver[]>,
) {
  const reports = (store.data.reports ??= [])
  function trim(now: number) {
    let n = Math.max(0, reports.length - maxReports)
    while (n < reports.length && reports[n].at <= now - lifetime) n++
    if (n) reports.splice(0, n)
    return n
  }
  if (trim(Date.now())) store.save()
  function lookup(room: string, id: string) {
    const matches = reports.filter(
      (r) => r.room === room && r.at > Date.now() - lifetime && r.ids.includes(id),
    )
    return matches.length === 1 ? matches[0] : undefined
  }
  ctx.on(
    'chat/quote-source',
    ({ target, selfId, messageId }) => {
      const r = lookup(key({ ...target, selfId }), String(messageId))
      if (r)
        return {
          at: r.at,
          text:
            '订阅播报，来源 ' +
            r.plugin +
            ' / ' +
            r.feature +
            '。如明确要求停止该来源，调用 subscription_cancel，传本轮请求消息 ID，勿按昵称猜测。',
        }
    },
    { prepend: true },
  )
  ctx.on('message', (s) => {
    const id = s.quote?.id ?? s.elements?.find((e) => e.type === 'quote')?.attrs.id
    if (
      !id ||
      !s.target ||
      s.userId === s.bot.selfId ||
      !ctx.root.config.enabled ||
      ctx.root.config.debug
    )
      return
    if (lookup(key({ ...s.target, selfId: s.bot.selfId }), String(id)) && s.content?.trim())
      ctx.requestTurn(s)
  })
  async function run(turn: ToolContext, args: Record<string, unknown>, cancel: boolean) {
    const session = turn.session
    const id = String(args.messageId ?? '')
    const read = () => turn.sourceMessage?.(id)
    const msg = read()
    const t = turn.target
    if (
      !id ||
      !msg?.userId ||
      !(msg.authority >= 1) ||
      !t ||
      !session?.bot ||
      !turn.selfId ||
      !session.platformTurn
    )
      return fail('请提供本轮真实请求消息 ID。')
    if (
      Object.keys(args).some(
        (k) => !(cancel ? ['messageId', 'ref'] : ['messageId', 'mode', 'page']).includes(k),
      )
    )
      return fail('只能操作当前会话，引用由原消息自动识别。')
    const target = { ...t, selfId: turn.selfId }
    const room = key(target)
    const bot = ctx.bots.get(t.botId, t.platform)
    const current = () => {
      const live = read()
      return !!(
        live &&
        live.authority >= 1 &&
        live.userId === msg.userId &&
        live.replyId === msg.replyId &&
        live.text === msg.text &&
        session.platformTurn &&
        session.bot?.id === t.botId &&
        session.bot.platform === t.platform &&
        session.bot.selfId === target.selfId &&
        bot?.status === 'online' &&
        ctx.bots.get(t.botId, t.platform) === bot &&
        !ctx.signal.aborted &&
        ctx.root.config.enabled &&
        !ctx.root.config.debug &&
        listed(ctx, target) &&
        (t.type !== 'private' || t.id === msg.userId)
      )
    }
    if (!bot || !current()) return fail('当前会话不可用。')
    const privileged = () => Math.min(session.authority, read()?.authority ?? 0) >= 4
    let owner = false
    if (
      !privileged() &&
      t.type === 'group' &&
      bot.getGuildMember &&
      bot.supportsApi?.('getGuildMember') !== false
    ) {
      try {
        const member = await bot.getGuildMember(t.id, msg.userId)
        owner = member?.user?.id === msg.userId && member.roles?.includes('owner') === true
      } catch {}
    }
    const valid = () => current() && (owner || privileged())
    if (!valid()) return fail('仅本群群主或权限 4 及以上的用户可以管理播报。')
    const permitted = (plugin: string) =>
      matchesPluginFilter(ctx.root.config.pluginFilters?.[plugin.split('@')[0]], {
        platform: t.platform,
        bot: session.bot,
        type: t.type,
        channelId: t.id,
        isPrivate: t.type === 'private',
        guildId: t.type === 'group' ? t.id : undefined,
        userId: msg.userId,
        authority: read()?.authority,
      })
    const quoted = msg.replyId ? lookup(room, msg.replyId) : undefined
    const ref = String(args.ref ?? '')
    if (cancel && msg.replyId && (!quoted?.ref || (ref && ref !== quoted.ref)))
      return fail('无法唯一确认引用的订阅，未退订。请查看本会话订阅后重新指定。')
    const wanted = quoted?.ref || ref
    if (cancel && !wanted)
      return fail('请引用原播报，或先通过 subscription_records 查询本会话的订阅编号。')
    const entries: Array<{
      plugin: string
      feature: string
      name: string
      ref?: string
      binding?: string
      source: SubscriptionSource
    }> = []
    for (const [plugin, source] of sources) {
      if ((quoted && cancel && plugin !== quoted.plugin) || !permitted(plugin)) continue
      for (const f of await features(source, cancel ? quoted?.feature : undefined)) {
        if (cancel && quoted && f.id !== quoted.feature) continue
        for (const row of await receivers(source, f)) {
          if (key(row) !== room) continue
          const token = reference(room, plugin, f.id, row.binding)
          if (cancel && token !== wanted) continue
          entries.push({
            plugin,
            source,
            feature: f.id,
            name: clean(f.name),
            ref: token,
            binding: row.binding,
          })
        }
      }
    }
    if (!valid()) return fail('请求或权限已变更。')
    if (cancel) {
      const item = entries[0]
      if (entries.length !== 1 || !item?.binding || !item.source.cancel)
        return fail('原订阅已取消、重新建立或无法唯一确认。未更改任何订阅。')
      const stillCurrent = () =>
        valid() && permitted(item.plugin) && sources.get(item.plugin) === item.source
      if (!stillCurrent()) return fail('插件已重载，请重试。')
      return item.source.cancel({
        feature: item.feature,
        target,
        binding: item.binding,
        valid: stillCurrent,
      })
    }
    const describe = (r: Pick<Report, 'plugin' | 'feature' | 'name' | 'ref'>) => ({
      plugin: r.plugin,
      feature: r.feature,
      name: r.name,
      ...(r.ref && entries.some((e) => e.ref === r.ref && e.source.cancel) ? { ref: r.ref } : {}),
    })
    const visible = new Map<string, boolean>()
    const history =
      args.mode === 'recent'
        ? reports
            .filter((r) => {
              if (r.room !== room || r.at <= Date.now() - lifetime) return false
              if (!visible.has(r.plugin)) visible.set(r.plugin, permitted(r.plugin))
              return visible.get(r.plugin)
            })
            .reverse()
        : []
    const record = (r: Report) => ({
      ...describe(r),
      messageIds: r.ids,
      at: new Date(r.at).toISOString(),
    })
    const page = Number(args.page ?? 1)
    if (!Number.isSafeInteger(page) || page < 1) return fail('页码从 1 开始。')
    const start = (page - 1) * 10
    const recent = args.mode === 'recent'
    const rows = recent
      ? history.slice(start, start + 10).map(record)
      : entries.slice(start, start + 10).map(describe)
    return {
      ok: true,
      quoted: quoted && permitted(quoted.plugin) ? record(quoted) : null,
      rows,
      page,
      total: recent ? history.length : entries.length,
      message:
        '仅当前会话。可用 subscription_cancel 取消带 ref 的来源。引用无法确认、存在同名或意图不明时先向用户确认。',
    }
  }
  ctx.tool?.(
    (turn: ToolContext): ToolSpec[] => {
      if (
        (!sources.size && !reports.length) ||
        !turn.session?.platformTurn ||
        !turn.target ||
        !turn.selfId ||
        (!(turn.session.authority >= 4) && turn.target.type !== 'group')
      )
        return []
      const messageId = {
        type: 'string',
        description: '本轮用户发出请求的原消息 ID，不填被引用的播报 ID。',
      }
      const execute = (cancel: boolean) => (args: Record<string, unknown>) =>
        run(turn, args, cancel).catch(() => {
          ctx.logger.warn('订阅记录操作未确认，请重新查询。')
          return fail('操作未确认，请重新查询订阅记录。')
        })
      return [
        {
          name: 'subscription_records',
          description:
            '群主或权限 4 起查询本会话的订阅来源或最近播报。quoted 自动定位引用，ref 区分同名来源。',
          required: ['messageId'],
          properties: {
            messageId,
            mode: {
              type: 'string',
              enum: ['active', 'recent'],
              description: '默认当前订阅，recent 查最近播报。',
            },
            page: { type: 'integer', minimum: 1 },
          },
          execute: execute(false),
        },
        {
          name: 'subscription_cancel',
          description:
            '仅在用户明确要求停止播报时取消本会话的一个来源。引用播报只传 messageId。无引用先查 subscription_records，有歧义先询问。',
          required: ['messageId'],
          properties: {
            messageId,
            ref: { type: 'string', description: '未引用时必填，原样使用查询返回的 ref。' },
          },
          execute: execute(true),
        },
      ]
    },
    ['subscription_records', 'subscription_cancel'],
  )
  return (plugin: string, entry: SubscriptionFeature, t: Receiver, ids: string[]) => {
    const room = key(t)
    const at = Date.now()
    reports.push({
      room,
      plugin,
      feature: entry.id,
      name: clean(entry.name),
      at,
      ids: [...new Set(ids.filter(Boolean))],
      ref: reference(room, plugin, entry.id, t.binding),
    })
    trim(at)
    store.save()
  }
}
