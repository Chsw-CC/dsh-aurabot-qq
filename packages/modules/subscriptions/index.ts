import { createHash, randomInt } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import type { Target } from '../../../src/types/core/target.ts'
import type { IdentityDirectory } from '../../../src/core/store/identity.ts'
import { listMembership } from '../../../src/chat/inbound/filter/global-access.ts'
import type {
  SubscriptionSource,
  SubscriptionFeature,
  SubscriptionSubject,
  SubscriptionNotice,
  SubscriptionDelivery,
  SubscriptionDispatcher,
} from '../../sdk/types/context.js'

export const name = '订阅推送中心'
export const description = '将订阅来源连到白名单中的群、频道和私聊。'
export const kind = 'service'
export const botScoped = false
export const inject = ['database', 'identity-directory']
type Address = Target & { selfId: string }
type Route = { mode: 'all' | 'one'; targets: string[]; chance: number }
type Plan = {
  routes: Route[]
  revision: number
  custom: boolean
  bindings?: Record<string, string>
}
type Entry = {
  expires: number
  selected: string[]
  done: string[]
  attempts: number
  retryAt: number
}
const key = (t: Address) => JSON.stringify([t.platform, t.botId, t.selfId, t.type, t.id])
const scope = (plugin: string, feature: string) => JSON.stringify([plugin, feature])
const digest = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex')
function storage<T>(file: string) {
  const data: Record<string, T> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  return {
    data,
    save() {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file + '.tmp', JSON.stringify(data))
      renameSync(file + '.tmp', file)
    },
  }
}
function listed(ctx: PluginContext, t: Address) {
  const bot = ctx.bots.get(t.botId, t.platform)
  const gate = ctx.root.config.inboundAccess
  if (
    !bot ||
    !gate ||
    !t.selfId ||
    bot.selfId !== t.selfId ||
    bot.platform !== t.platform ||
    bot.id !== t.botId
  )
    return false
  const whole = gate.allBots?.some((b) => b.platform === t.platform && b.botId === t.botId)
  return (
    listMembership(
      gate,
      bot,
      { type: t.type, channelId: t.id, userId: t.type === 'private' ? t.id : '' },
      !!whole,
    ) === 'whitelisted'
  )
}
export function destinations(ctx: PluginContext) {
  const directory = ctx.require<IdentityDirectory>('identity-directory')
  const result = new Map<
    string,
    Address & { key: string; name: string; online: boolean; seenIn: string[] }
  >()
  const gate = ctx.root.config.inboundAccess
  if (!gate) return result
  for (const bot of ctx.bots.list()) {
    if (!bot.selfId) continue
    const add = (id: string, type: Target['type'], name = '', seenIn: string[] = []) => {
      const t = { platform: bot.platform, botId: bot.id, selfId: bot.selfId, type, id }
      if (!id || id.endsWith('*') || !listed(ctx, t)) return
      const k = key(t)
      if (!result.has(k) || name)
        result.set(k, { ...t, key: k, name: name || id, seenIn, online: bot.status === 'online' })
    }
    const channels = new Map<string, string>()
    for (const table of ['channels', 'users'] as const) {
      const { rows } = directory.list(table, bot.platform, bot.id, '', Number.MAX_SAFE_INTEGER, 0)
      for (const row of rows) {
        const type = row.kind === 'user' ? 'private' : row.kind
        if (row.kind === 'private') continue
        const name = row.name?.trim()
        const label =
          type !== 'private' && name && name !== row.id
            ? name
            : row.alias || name || row.nickname || row.id
        const seenIn =
          type === 'private'
            ? row.channelId.filter((id) => channels.has(id)).map((id) => channels.get(id)!)
            : []
        add(row.id, type, label, seenIn)
        if (
          type !== 'private' &&
          result.has(
            key({ platform: bot.platform, botId: bot.id, selfId: bot.selfId, type, id: row.id }),
          )
        )
          channels.set(row.id, label)
      }
    }
    for (const rule of gate.groups) if (!channels.has(rule.id)) add(rule.id, 'group')
    for (const rule of gate.privateUsers) add(rule.id, 'private')
  }
  return result
}
function createTargetReader(ctx: PluginContext) {
  let refresh: Promise<void> | undefined
  async function fillNames(missing: Address[]) {
    const directory = ctx.require<IdentityDirectory>('identity-directory')
    const queue = missing.values()
    async function worker() {
      for (const t of queue) {
        if (ctx.signal.aborted || !ctx.root.config.enabled) return
        if (t.type === 'private' || !listed(ctx, t)) continue
        const bot = ctx.bots.get(t.botId, t.platform)
        if (bot) await directory.resolveChannelName?.(bot, t.type, t.id)
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, missing.length) }, worker))
  }
  return async function readTargets(backfill = false) {
    const targets = [...destinations(ctx).values()]
    if (!backfill) return { targets, namesPending: !!refresh }
    if (!refresh) {
      const missing = targets.filter((t) => t.online && t.type !== 'private' && t.name === t.id)
      if (!missing.length) return { targets, namesPending: false }
      refresh = fillNames(missing).finally(() => {
        refresh = undefined
      })
    }
    let timer: ReturnType<typeof setTimeout>
    await Promise.race([
      refresh,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 700)
      }),
    ]).finally(() => clearTimeout(timer))
    return { targets: [...destinations(ctx).values()], namesPending: !!refresh }
  }
}

export function selectTargets(routes: Route[], pick = (n: number) => randomInt(n)) {
  const chosen = new Set<string>()
  for (const r of routes) {
    if (!r.targets.length || (r.chance < 100 && pick(100) >= r.chance)) continue
    const targets = r.mode === 'one' ? [r.targets[pick(r.targets.length)]] : r.targets
    for (const k of targets) chosen.add(k)
  }
  return [...chosen]
}
const ids = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.flatMap(ids)
  if (typeof v === 'string' || typeof v === 'number') return [String(v)]
  const r = v as { id?: string; message_id?: string }
  return r?.id || r?.message_id ? [String(r.id ?? r.message_id)] : []
}
function validate(features: SubscriptionFeature[]) {
  if (
    !Array.isArray(features) ||
    features.some(
      (f) =>
        !f ||
        typeof f.name !== 'string' ||
        !f.name.trim() ||
        typeof f.id !== 'string' ||
        !f.id.trim(),
    ) ||
    new Set(features.map((f) => f.id)).size !== features.length
  )
    throw Error('订阅来源 ID 或名称无效，或 ID 重复')
}

async function readFeatures(source: SubscriptionSource, id?: string) {
  if (typeof source.features !== 'function') return source.features
  const entries = await source.features(id)
  validate(entries)
  if (entries.some((entry) => !Array.isArray(entry.origins))) throw Error('缺少来源的订阅会话')
  return entries
}

const dynamic = (entry: SubscriptionFeature): entry is SubscriptionSubject => 'origins' in entry
const bindings = (entry: SubscriptionSubject) =>
  Object.fromEntries(entry.origins.map((t) => [key(t), t.binding || key(t)]))

const bindingRevision = (entry: SubscriptionFeature) =>
  dynamic(entry)
    ? digest(Object.entries(bindings(entry)).sort(([a], [b]) => a.localeCompare(b)))
    : undefined

export function apply(ctx: PluginContext) {
  const sources = new Map<string, SubscriptionSource>()
  const plans = storage<Plan>(ctx.dataDir('routes.json'))
  const ledger = storage<Entry>(ctx.dataDir('dispatch.json'))
  const get = (plugin: string, feature: string) => plans.data[scope(plugin, feature)]
  function currentPlan(plugin: string, entry: SubscriptionFeature) {
    const plan = get(plugin, entry.id)
    if (!plan?.custom || !plan.bindings || !dynamic(entry)) return plan
    const before = plan.bindings
    const after = bindings(entry)
    const same = (k: string) => before[k] !== undefined && before[k] === after[k]
    const added = Object.keys(after).filter((k) => !same(k))
    if (!added.length && Object.keys(before).every(same)) return plan
    const retain = Object.keys(before).some(same)
    const routes = retain
      ? plan.routes
          .map((r) => ({
            ...r,
            targets: r.targets.filter((k) => before[k] === undefined || same(k)),
          }))
          .filter((r) => r.targets.length)
      : []
    if (retain && added.length && plan.routes.length)
      routes.push({ mode: 'all', chance: 100, targets: added })
    const next = { routes, revision: plan.revision + 1, custom: retain, bindings: after }
    const id = scope(plugin, entry.id)
    plans.data[id] = next
    try {
      plans.save()
    } catch (error) {
      plans.data[id] = plan
      throw error
    }
    return next
  }
  function inherited(plugin: string, origin: Address) {
    const from = key(origin)
    const config = ctx.root.config.ext?.['shangxueink/subscription-router'] as
      { rules?: Array<Route & { origin: string; plugin: string }> } | undefined
    const rule = config?.rules?.find(
      (r) => r.origin === from && (r.plugin === plugin || r.plugin === plugin.split('@')[0]),
    )
    return {
      mode: rule?.mode ?? 'all',
      chance: 100,
      targets: rule ? [...new Set(rule.targets)] : [from],
    } as Route
  }
  const panel = { access: 'panel' as const }
  const readTargets = createTargetReader(ctx)
  ctx.server.get('/subscriptions/targets', async () => ({ ok: true, ...(await readTargets()) }), panel)
  ctx.server.get(
    '/subscriptions/board',
    async () => {
      const catalog = Promise.all(
        [...sources].map(async ([plugin, s]) => {
          const entries = await readFeatures(s)
          const shared = typeof s.features === 'function' ? [] : ((await s.origins?.()) ?? [])
          return {
            plugin,
            name: s.name,
            emptyHint: s.emptyHint,
            features: entries.map((f) => {
              const saved = currentPlan(plugin, f)
              const defaults: Route[] = []
              const direct = new Set<string>()
              for (const t of dynamic(f) ? f.origins : shared) {
                if (!listed(ctx, t)) continue
                if (dynamic(f)) direct.add(key(t))
                else {
                  const r = inherited(plugin, t)
                  if (r.mode === 'all') for (const k of r.targets) direct.add(k)
                  else defaults.push(r)
                }
              }
              if (direct.size) defaults.unshift({ mode: 'all', chance: 100, targets: [...direct] })
              return {
                id: f.id,
                name: f.name,
                identity: f.identity,
                description: f.description,
                revision: saved?.revision ?? 0,
                bindingRevision: bindingRevision(f),
                custom: !!saved?.custom,
                routes: saved?.custom ? saved.routes : defaults,
              }
            }),
          }
        }),
      )
      const [board, entries] = await Promise.all([readTargets(true), catalog])
      return { ok: true, sources: entries, ...board }
    },
    panel,
  )
  ctx.server.post(
    '/subscriptions/board',
    async (req) => {
      const {
        plugin,
        feature,
        revision,
        bindingRevision: expected,
        routes,
        reset,
      } = await ctx.server.body(req)
      const error = (message: string) => ({ ok: false, message })
      const source = sources.get(plugin)
      if (!source || typeof feature !== 'string') return error('来源已停用，请刷新。')
      const entry = (await readFeatures(source, feature)).find((f) => f.id === feature)
      if (!entry || sources.get(plugin) !== source) return error('来源已停用或已退订，请刷新。')
      if (expected !== undefined && expected !== bindingRevision(entry))
        return error('订阅名单已变化，请刷新后再编辑。')
      const id = scope(plugin, feature)
      const previous = currentPlan(plugin, entry)
      if ((previous?.revision ?? 0) !== revision)
        return error('设置已在其他页面更改，请刷新后重试。')
      if (!Array.isArray(routes) || routes.length > 100) return error('最多设置 100 组投递。')
      const targets = destinations(ctx)
      const next: Route[] = []
      if (reset !== true)
        for (const r of routes) {
          if (
            !r ||
            !['one', 'all'].includes(r.mode) ||
            !Number.isInteger(r.chance) ||
            r.chance < 1 ||
            r.chance > 100 ||
            !Array.isArray(r.targets) ||
            !r.targets.length ||
            r.targets.some((k: unknown) => typeof k !== 'string' || !targets.has(k))
          )
            return error('请检查策略和白名单，移除已失效的目标。')
          next.push({ mode: r.mode, chance: r.chance, targets: [...new Set<string>(r.targets)] })
        }
      plans.data[id] = {
        routes: next,
        revision: revision + 1,
        custom: reset !== true,
        ...(dynamic(entry) && { bindings: bindings(entry) }),
      }
      try {
        plans.save()
      } catch (e) {
        if (previous) plans.data[id] = previous
        else delete plans.data[id]
        throw e
      }
      return { ok: true, revision: revision + 1 }
    },
    panel,
  )
  const fail = (): SubscriptionDelivery => ({ ok: false, receipts: [] })
  async function deliver(
    plugin: string,
    n: SubscriptionNotice,
    signal?: AbortSignal,
  ): Promise<SubscriptionDelivery> {
    const source = sources.get(plugin)
    if (
      !source ||
      typeof n.feature !== 'string' ||
      !n.feature ||
      signal?.aborted ||
      ctx.signal.aborted ||
      !ctx.root.config.enabled ||
      ctx.root.config.debug
    )
      return fail()
    const entry = (await readFeatures(source, n.feature)).find((f) => f.id === n.feature)
    if (!entry || sources.get(plugin) !== source) return fail()
    const plan = currentPlan(plugin, entry)
    const active = () =>
      !ctx.signal.aborted &&
      !signal?.aborted &&
      ctx.root.config.enabled &&
      !ctx.root.config.debug &&
      sources.get(plugin) === source &&
      get(plugin, n.feature) === plan &&
      (n.expiresAt ?? Infinity) > Date.now()
    if (!active() || typeof n.key !== 'string' || !n.key) return fail()
    const origin = n.source
    if (dynamic(entry)) {
      if (!origin || !entry.origins.some((t) => key(t) === key(origin))) return fail()
    } else if (
      !plan?.custom &&
      (!origin || !source.origins || !(await source.origins()).some((t) => key(t) === key(origin)))
    )
      return fail()
    if (!active() || (!plan?.custom && !listed(ctx, origin!))) return fail()
    const routes: Route[] = plan?.custom
      ? plan.routes
      : dynamic(entry)
        ? [{ mode: 'all', chance: 100, targets: [key(origin!)] }]
        : [inherited(plugin, origin!)]
    const allowed = new Map<string, Address>()
    for (const route of routes)
      for (const k of route.targets) {
        try {
          const [platform, botId, selfId, type, id] = JSON.parse(k)
          const t = { platform, botId, selfId, type, id }
          if (['channel', 'private', 'group'].includes(type) && listed(ctx, t)) allowed.set(k, t)
        } catch {
          continue
        }
      }
    if (!allowed.size) return fail()
    const now = Date.now()
    const id = digest([plugin, n.feature, plan?.custom ? '' : key(origin!), n.key])
    for (const k in ledger.data) if (ledger.data[k].expires <= now) delete ledger.data[k]
    let row = ledger.data[id]
    if (!row) {
      const eligible = routes.map((r) => ({
        ...r,
        targets: r.targets.filter((k) => allowed.has(k)),
      }))
      row = ledger.data[id] = {
        selected: selectTargets(eligible),
        done: [],
        attempts: 0,
        retryAt: 0,
        expires: Math.min(n.expiresAt ?? Infinity, now + 86400000),
      }
      ledger.save()
    }
    const receipts: SubscriptionDelivery['receipts'] = []
    if (row.done.length === row.selected.length) return { ok: true, receipts }
    if (row.retryAt > now || row.attempts >= 6) return fail()
    row.retryAt = now + Math.min(120000, 5000 * 2 ** row.attempts++)
    ledger.save()
    for (const k of row.selected) {
      if (!active()) return fail()
      const t = allowed.get(k)
      if (row.done.includes(k) || !t || !listed(ctx, t) || (!plan?.custom && !listed(ctx, origin!)))
        continue
      try {
        const bot = ctx.bots.get(t.botId, t.platform)
        if (!bot || bot.status !== 'online' || bot.selfId !== t.selfId) continue
        const receipt =
          t.type === 'private'
            ? await bot.sendPrivateMessage(t.id, n.content)
            : await bot.sendMessage(t.id, n.content)
        if (!ctx.text.sent(receipt)) throw Error('未确认')
        row.done.push(k)
        receipts.push({ target: t, ids: ids(receipt) })
        ledger.save()
      } catch {
        ctx.logger.warn(plugin + ' 订阅投递未确认，等待来源重试')
      }
    }
    return { ok: row.selected.length === row.done.length, receipts }
  }
  let queue = Promise.resolve()
  const service: SubscriptionDispatcher = {
    register(plugin, s) {
      if (
        sources.has(plugin) ||
        !s.name ||
        (typeof s.features !== 'function' && !s.features?.length)
      )
        throw Error('订阅来源或功能重复、无效')
      if (typeof s.features !== 'function') validate(s.features)
      sources.set(plugin, s)
      return () => {
        if (sources.get(plugin) === s) sources.delete(plugin)
      }
    },
    configured(plugin, feature) {
      const plan = get(plugin, feature)
      return plan?.custom ? !!plan.routes.length : undefined
    },
    publish(plugin, n, signal) {
      const job = queue.then(() => deliver(plugin, n, signal))
      queue = job.then(
        () => {},
        () => {},
      )
      return job
    },
  }
  ctx.provide('subscriptions', service)
  ctx.on('dispose', () => queue)
}
