import { oneBotAccountId } from '../../../../src/core/config/state/onebot.ts'
import { type OwnerPairing } from '../../../../src/core/bot/owner-pairing.ts'
import { discoverSatoriLogins, satoriEndpoints } from '../../../adapters/satori/src/client.ts'
import { listPersonas } from '../../../../src/persona/personas.ts'
import { randomUUID } from 'node:crypto'
import { redact } from '../../../../src/core/support/log/redact.ts'
import { isDeepStrictEqual } from 'node:util'
import type { createHttp } from '../../http.ts'
import type { AdapterRegistry } from '../../../../src/core/bot/adapter/registry.ts'
import type { createModules } from '../../../../src/core/module/kernel/create.ts'
import type { AurabotConfig } from '../../../../src/core/config/shape/defaults.ts'
import { mergeFromPanel } from '../../../../src/core/config/panel.ts'
import { instanceSettings, publicPluginSettings } from '../../../../src/core/config/plugin-settings.ts'
import { INSTANCE_RE, instanceKey } from '../../../../src/core/module/loader.ts'
type Data = Record<string, unknown>
interface Options {
  pairing?: OwnerPairing
  http: ReturnType<typeof createHttp>
  mods: ReturnType<typeof createModules>
  adapterRegistry: AdapterRegistry
  getConfig: () => AurabotConfig
  setConfig: (next: AurabotConfig) => unknown
  onReloadError: (error: Error) => void
}
function record(value: unknown): Data {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Data) : {}
}
const fail = (message: string) => ({ ok: false, message })
export function registerConnectionRoutes({ pairing, http, mods, adapterRegistry, getConfig, setConfig, onReloadError }: Options) {
  let catalogRevision = -1
  let catalog: ReturnType<typeof mods.adapterCatalog.list> = []
  function connections() {
    const rows = adapterRegistry.connections()
    for (const { instance, reason } of mods.failedAdapters()) {
      if (!rows.some((row) => row.instance === instance))
        rows.push({ instance, platform: '', id: '', selfId: '', status: 'error', reason: redact(reason).slice(0, 400) })
    }
    const cfg = getConfig()
    const revision = mods.navigationRevision()
    if (catalogRevision !== revision) {
      catalog = mods.adapterCatalog.list()
      catalogRevision = revision
    }
    const configured = new Set<string>()
    const disabled = new Set<string>()
    for (const adapter of catalog) {
      const base = record(cfg.ext[adapter.id])
      const instances = Array.isArray(base.instances) ? base.instances.map(record) : []
      const enabled = cfg.modules[adapter.id]?.enabled
      if (!cfg.modules[adapter.id]?.baseDisabled && (cfg.modules[adapter.id]?.instanceBotIds?.includes(adapter.id) || adapter.fields.some(field => Object.hasOwn(base, field.key)))) instances.unshift({ id: '', enabled, config: base })
      for (const item of instances) {
        const instance = item.id ? instanceKey(adapter.id, String(item.id)) : adapter.id
        configured.add(instance)
        if (enabled === false || item.enabled === false) disabled.add(instance)
        const settings = record(item.config)
        const platform = String(settings.platform || base.platform || adapter.platforms.find(p => p !== '*') || '')
        const existing = rows.find(row => row.instance === instance)
        if (existing) {
          if (!existing.platform) existing.platform = platform
          continue
        }
        rows.push({ instance, platform, id: instance, selfId: '', status: 'offline', reason: item.enabled === false || !enabled ? '已停用' : '等待连接' })
      }
    }
    return rows.map(row => ({ ...row, instanceScoped: cfg.modules[row.instance.split('@')[0]]?.instanceBotIds?.includes(row.instance) === true, adapterEnabled: !disabled.has(row.instance), configured: configured.has(row.instance) || row.status === 'online' }))
  }
  http.route('/panel/connections', () => ({ ok: true, connections: connections() }))
  http.route('/panel/adapters', () => {
    const cfg = getConfig()
    const installed = mods.adapterCatalog.list()
    const forms = publicPluginSettings(cfg.ext, new Map(installed.map((d) => [d.id, d.fields])))
    return {
      ok: true,
      owners: cfg.owners,
      adapters: installed.map(({ validate, normalize, ...d }) => ({
        ...d,
        enabled: cfg.modules[d.id]?.enabled === true,
        settings: forms[d.id] ?? {},
      })),
      connections: connections(),
    }
  })
  http.route('/panel/satori/logins', async req => {
    if (req.method !== 'POST') return fail('请使用 POST')
    const { endpoint, token, instance } = record(await http.readBody(req))
    if (typeof endpoint !== 'string' || !endpoint.trim()) return fail('请先填写 Satori 服务地址')
    let credential = typeof token === 'string' ? token : ''
    try {
      if (!credential && instance && token !== null) {
        const [id, suffix] = String(instance).split('@')
        if (id !== 'adapter-satori') return fail('实例无效')
        const saved = instanceSettings(getConfig().ext[id], [{ key: 'token', type: 'password' }], suffix)
        if (typeof saved.token === 'string' && typeof saved.endpoint === 'string' && satoriEndpoints(saved.endpoint).ws === satoriEndpoints(endpoint).ws) credential = saved.token
      }
      return { ok: true, logins: await discoverSatoriLogins(endpoint, credential) }
    } catch { return fail('无法读取登录账号，请检查服务地址、访问令牌和服务端连接。') }
  })
  http.route('/panel/adapter-form', async (req) => {
    const { adapterId } = record(await http.readBody(req))
    const adapter = mods.adapterCatalog.list().find(entry => entry.id === adapterId)
    if (!adapter) return fail('请选择已安装的平台适配器')
    const { validate, normalize, ...form } = adapter
    const settings = publicPluginSettings(getConfig().ext, new Map([[adapter.id, adapter.fields]]))
    return { ok: true, adapter: { ...form, settings: settings[adapter.id] ?? {} } }
  })
  http.route('/panel/connect/remove', async req => {
    if (req.method !== 'POST') return fail('请使用 POST')
    const { instance } = record(await http.readBody(req))
    if (typeof instance !== 'string') return fail('机器人实例无效')
    const [id, suffix, extra] = instance.split('@')
    const adapter = mods.adapterCatalog.list().find(row => row.id === id)
    if (!adapter || extra !== undefined || (suffix !== undefined && !INSTANCE_RE.test(suffix))) return fail('找不到适配器实例')
    const cfg = getConfig()
    const old = record(cfg.ext[id])
    const rows = Array.isArray(old.instances) ? old.instances.map(record) : []
    if (suffix && !rows.some(row => row.id === suffix)) return fail('实例已移除')
    if (!suffix && cfg.modules[id]?.baseDisabled) return fail('实例已移除')
    const remaining = suffix ? rows.filter(row => row.id !== suffix) : rows.map(row => ({
      ...row, config: instanceSettings(old, adapter.fields, String(row.id)),
    }))
    const settings = suffix ? { ...old, instances: remaining } : { instances: remaining }
    const baseDisabled = !suffix || Boolean(cfg.modules[id]?.baseDisabled)
    const modules = { ...cfg.modules, [id]: { ...cfg.modules[id], baseDisabled, instanceBotIds: cfg.modules[id]?.instanceBotIds?.filter(key => key !== instance), enabled: cfg.modules[id]?.enabled === true && (!baseDisabled || remaining.length > 0) } }
    const priorBots = cfg.modules[id]?.legacyOneBotInstances
    if (priorBots) modules[id].legacyOneBotInstances = priorBots.filter(key => key !== instance)
    const botIds = new Set([instance, oneBotAccountId(instance, priorBots), ...connections().filter(row => row.instance === instance).map(row => row.id)])
    const platforms = new Set(connections().filter(row => row.instance === instance).map(row => row.platform))
    const removedScope = (scope: { botId?: string; platform: string }) => scope.botId && botIds.has(scope.botId) && (scope.botId === instance || platforms.has(scope.platform))
    const bots = { ...cfg.chatModels?.bots }
    const pendingBots = { ...cfg.chatModels?.pendingBots }
    delete pendingBots[instance]
    for (const key of Object.keys(bots)) {
      if (!key.startsWith('[')) continue
      try {
        const [platform, botId] = JSON.parse(key)
        if (removedScope({ platform, botId })) delete bots[key]
      } catch { /* 早期版本允许任意键。 */ }
    }
    setConfig({ ...cfg, modules, chatModels: { ...cfg.chatModels, bots, pendingBots }, ext: { ...cfg.ext, [id]: settings },
      ...(cfg.persona && { persona: { ...cfg.persona, bindings: (cfg.persona.bindings || []).filter(row => !removedScope(row)) } }),
      ...(cfg.inboundAccess && { inboundAccess: { ...cfg.inboundAccess, allBots: cfg.inboundAccess.allBots?.filter(row => !removedScope(row)),
        privateUsers: cfg.inboundAccess.privateUsers.filter(row => !removedScope(row)), groups: cfg.inboundAccess.groups.filter(row => !removedScope(row)),
        blockedUsers: cfg.inboundAccess.blockedUsers.filter(row => !removedScope(row)), blockedGroups: cfg.inboundAccess.blockedGroups?.filter(row => !removedScope(row)) } }),
      owners: cfg.owners.filter(owner => !removedScope(owner)) })
    await mods.sync()
    return { ok: true }
  })
  http.route('/panel/connect/owner', async (req) => {
    if (req.method !== 'POST') return fail('请使用 POST')
    const { instance, platform, botId, ownerId, selfId } = record(await http.readBody(req))
    const bot = connections().find(row => row.instance === instance && row.platform === platform && row.instance.split('@')[0] !== 'sandbox' && row.id === botId && row.status === 'online')
    if (!bot) return fail('请等待机器人上线后再绑定主人')
    if (ownerId !== undefined) return fail('请通过私聊验证码绑定主人')
    if (selfId && bot.selfId !== selfId) return fail('登录账号已变化，请重新核对账号')
    if (!pairing || !bot.selfId) return fail('请等待机器人上线')
    try { return { ok: true, ...pairing.issue(bot.platform, bot.id, bot.selfId) } }
    catch (error) { return fail(error.message) }
  })
  http.route('/panel/connect', async (req) => {
    if (req.method !== 'POST') return fail('请使用 POST')
    const body = record(await http.readBody(req))
    const { adapterId, platform } = body
    if (body.instance !== undefined && typeof body.instance !== 'string') return fail('实例名无效')
    let instance = typeof body.instance === 'string' ? body.instance : ''
    const adapter = await mods.adapterCatalog.resolve(adapterId)
    if (!adapter) return fail('请选择已安装的平台适配器')
    if (
      typeof platform !== 'string' ||
      !/^[a-z][\w.-]{0,63}$/.test(platform) ||
      !adapter.platforms.includes(platform)
    )
      return fail('平台与适配器不匹配')
    const requestId = body.requestId
    if (requestId !== undefined && (typeof requestId !== 'string' || !/^[a-f0-9]{32}$/i.test(requestId))) return fail('无效的接入请求')
    let setupModel: { provider: string; model: string } | undefined
    if (body.setupModel !== undefined) {
      const { provider, model } = record(body.setupModel)
      if (body.newAccount !== true || typeof provider !== 'string' || typeof model !== 'string' ||
        Boolean(provider) !== Boolean(model) || [provider, model].some(v => v.length > 512 || /[\p{Cc}]/u.test(v)))
        return fail('所选模型无效')
      setupModel = { provider, model }
    }
    if (body.newAccount === true) {
      if (body.ownerIds !== undefined && (!Array.isArray(body.ownerIds) || body.ownerIds.length > 0)) return fail('请在机器人上线后通过私聊绑定主人')
      if (typeof body.persona !== 'string' || !listPersonas().some(card => card.id === body.persona)) return fail('请选择可用的角色卡')
    }
    if (instance && (!adapter.reusable || !INSTANCE_RE.test(instance)))
      return fail('此适配器不支持该实例名')
    const cfg = getConfig()
    const id = adapter.id
    if (
      body.settings !== undefined &&
      (body.settings === null || typeof body.settings !== 'object' || Array.isArray(body.settings))
    )
      return fail('适配器配置应为对象')
    const input = { ...record(body.settings) }
    if (body.newAccount === true && id === 'adapter-onebot' && !/^\d+$/.test(String(input.selfId || '').trim())) return fail('请填写用于核对网关的机器人 QQ 号')
    const keys = new Set(adapter.fields.map((f) => f.key))
    if (Object.keys(input).some((key) => !keys.has(key))) return fail('含有适配器未声明的配置项')
    if (keys.has('platform')) input.platform = platform
    const old = record(cfg.ext[id])
    const rows = Array.isArray(old.instances) ? old.instances.map(record) : []
    const baseTaken = !cfg.modules[id]?.baseDisabled && (adapterRegistry.connections().some(r => r.instance === id) ||
      adapter.fields.some(f => Object.hasOwn(old, f.key)) || cfg.modules[id]?.enabled === true)
    let revising = false
    if (body.newAccount === true && typeof requestId === 'string') {
      const replay = cfg.modules[id]?.baseCreationId === requestId && !cfg.modules[id]?.baseDisabled ? id
        : rows.some(row => row.id === 'bot-' + requestId) ? instanceKey(id, 'bot-' + requestId) : ''
      if (replay && !body.revise) return { ok: true, instance: replay, platform }
      if (replay) {
        if (body.revise && cfg.owners.some(owner => owner.platform === platform && owner.botId === oneBotAccountId(replay, cfg.modules[id]?.legacyOneBotInstances))) {
          return fail('此实例已经绑定主人，请到机器人页面管理已绑定的账号')
        }
        revising = true
        instance = replay === id ? '' : 'bot-' + requestId
      }
    }
    if (body.newAccount === true && !revising && (baseTaken || rows.length > 0)) {
      if (!adapter.reusable) return fail('此适配器只支持一个账号')
      if (!instance) instance = 'bot-' + (requestId || randomUUID().slice(0, 8))
    }
    if (body.newAccount === true && !revising && instance && rows.some(row => row.id === instance)) return fail('实例名已被使用')
    const row = rows.find((r) => (r.id ?? r.name) === instance)
    const changes = { ...row, id: instance, enabled: true, config: { ...record(row?.config), ...input } }
    const settings = instance
      ? { instances: row ? rows.map((r) => (r === row ? changes : r)) : [...rows, changes] }
      : input
    const patch = { modules: { [id]: { enabled: true, ...(!instance && { baseDisabled: false, ...(typeof requestId === 'string' && { baseCreationId: requestId }) }) } }, ext: { [id]: settings } }
    const next = mergeFromPanel(cfg, patch, new Map(mods.fields).set(id, adapter.fields))
    const result = adapter.validate(instanceSettings(next.ext[id], adapter.fields, instance))
    if (result && !result.ok) return fail(result.error || '适配器配置无效')
    try {
      next.ext[id] = adapter.normalize(old, next.ext[id])
    } catch (error) {
      return fail(error instanceof Error ? error.message : '适配器配置无效')
    }
    const key = instance ? instanceKey(id, instance) : id
    if (body.newAccount === true) {
      next.setupGuideDismissed = true
      if (setupModel) {
        if (setupModel.model) next.chatModels.pendingBots[key] = setupModel
        else delete next.chatModels.pendingBots[key]
      }
      next.modules[id].instanceBotIds = [...new Set([...(cfg.modules[id]?.instanceBotIds || []), key])]
      const botId = oneBotAccountId(key, cfg.modules[id]?.legacyOneBotInstances)
      const bindings = (cfg.persona.bindings || []).filter(b => !(b.platform === platform && b.botId === botId && !b.type))
      next.persona = { ...next.persona, bindings: [...bindings, { platform, botId, persona: String(body.persona) }] }
    }
    if (!isDeepStrictEqual(cfg, next)) setConfig(next)
    else if (connections().some((row) => row.instance === key && row.status === 'error')) void mods.reload(id).catch(onReloadError)

    const bot = connections().find((b) => b.instance === key && (!b.platform || b.platform === platform))
    return { ok: true, state: bot?.status || 'waiting', instance: key, platform }
  })
  return connections
}
