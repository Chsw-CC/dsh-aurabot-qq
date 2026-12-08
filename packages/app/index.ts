import { migrateSessionTitles } from '../modules/chat/session/ownership.ts'
import { botAccountKey } from '../../src/core/bot/account-key.ts'
import { createOwnerPairing } from '../../src/core/bot/owner-pairing.ts'
import { createIdentityDirectory } from '../../src/core/store/identity.ts'
import { createBotProfiles } from '../../src/core/store/bot-profiles.ts'
import { createChatEngines, createChatHub } from './runtime/chat-engine.ts'
import { createPluginJournal } from './runtime/journal.ts'
import { createOutboundRuntime } from './runtime/outbound.ts'
import { createMessageCounts } from './runtime/message-counts.ts'
import { createTransport } from './runtime/transport.ts'
import { createChatGateway } from './runtime/chat-gateway.ts'
import { registerUpdateRoutes } from './panel/system/update.ts'
import { registerDiagnostics } from './panel/platform/diagnostics.ts'
import { registerBackups } from './panel/system/backups.ts'
import { registerLocalRoutes } from './panel/system/local.ts'
import { registerConnectionRoutes } from './panel/platform/connect.ts'
import { migrateBilibiliSessions } from './panel/platform/bilibili-session.ts'
import { biliQrFailureMessage, startBiliQr } from '../adapters/bilibili/src/qr.ts'
import { qqScanSessions } from '../adapters/qq/qq-official/src/qr.ts'
import { faceService } from '../../src/core/message/media/sticker.ts'
import { connectionRows, registerBootstrap } from './panel/system/bootstrap.ts'
import { registerNoticeHandling } from './panel/platform/notifications.ts'
import { registerActivityRoutes } from './panel/agent/activity.ts'
import { registerOutboundPolicyRoutes } from '../modules/output-style/outbound-policy.ts'
import { registerConfigRoutes } from './panel/system/config.ts'
import { registerPermissionRoutes } from './panel/system/permissions.ts'
import { registerPersonaRoutes } from './panel/agent/personas.ts'
import { registerModuleRoutes } from './panel/system/modules.ts'
import { registerContributors } from './panel/system/contributors.ts'
import { registerBridgeRoutes } from './panel/platform/open-api.ts'
import { consoleListener } from './panel/system/listener.ts'
import { registerModelRoutes } from './panel/agent/models.ts'
import { registerAvatarRoutes } from './panel/platform/avatar.ts'
import { readFileSync, mkdirSync } from 'node:fs'
import { join, resolve as resolvePath } from 'node:path'
import { ROOT as packageRoot } from '../../src/core/support/util/root.ts'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { loadConfig, commitConfig, publicConfig, ownerAuthorizationRevision } from '../../src/core/config/index.ts'
import { quietWindowOf } from '../../src/core/support/time/time-window.ts'
import { createLogger } from '../../src/core/support/log/logger.ts'
import { registerSecret } from '../../src/core/support/log/redact.ts'
import {
  workspaceDirOf,
  allWorkspaceDirsOf,
  WORKSPACE_TITLE,
  TOOL_WORKSPACE_TITLE,
} from '../../src/core/config/workspace.ts'
import { createPersonaMemoryRuntime } from './runtime/persona-memory.ts'
import { realWorkspace } from '../../src/core/runtime/workspace-move.ts'
import { checkAllowed } from '../../src/chat/policy/rules/access.ts'
import { canDelegate, commandKey } from '../../src/chat/policy/rules/delegation.ts'
import { localMediaServices } from '../../src/local/services.ts'
import { createLocal } from '../../src/local/index.ts'

import { createSendEvents } from '../../src/core/bot/send-events.ts'
import { roomOf } from '../../src/core/bot/room.ts'
import { listHostModels } from '../../src/core/llm/catalog.ts'
import { defaultModel, type AskModelOptions } from '../../src/core/llm/index.ts'
import { sandboxAdapterId } from '../../src/core/bot/sandbox.ts'
import { acceptsInbound } from '../../src/chat/inbound/filter/global-access.ts'
import { ownerRoom, isOwnerOf, ownerId, setOwnerBots } from '../../src/core/config/owners.ts'
import { createDialogue } from '../../src/core/llm/session-turn.ts'
import { createMediaAccess } from '../../src/core/message/media/media.ts'
import { prepareStorage } from '../../src/core/store/layout.ts'
import { dataDir, ensureDir } from '../../src/core/store/index.ts'
import { sessionStreamProxy } from '../../src/core/llm/usage/proxy.ts'
import { initUsage, usageReport, closeUsage } from '../../src/core/llm/usage/usage.ts'
import { createBotsAccessor } from '../../src/core/bot/instance/registry.ts'
import { registerDebugRoutes } from './debug.ts'
import { aurabotSystemPrompt, listPersonas, readPersona, currentPersonaText, resolvePersonaId, rulesText, seedPersonas, safeId, dataOwner, claimPending, hasRootData, personaNow } from '../../src/persona/personas.ts'
import { readLook, lookReferences, appearanceBlock } from '../../src/persona/persona-look.ts'
import { createModules, API_VERSION } from '../../src/core/module/index.ts'
import { createCommunity } from '../../src/core/module/market/community.ts'
import { proxyOptions } from '../../src/core/config/github-mirrors.ts'
import { createApprovalRelay } from '../../src/security/approval.ts'
import { captureSystemPrompt } from '../../src/security/leak-guard.ts'
import { pauseSessionOpening, resumeSessionOpening } from '../modules/chat/session/reset-guard.ts'
import { archiveMappedSessions } from '../modules/chat/session/ownership.ts'
import { applyPendingReset, applyPendingRollback } from './backup/reset.ts'
import { applyPendingRestore, pendingModules, setPendingModules } from './backup/backup.ts'
import { cleanText } from '../../src/core/support/util/text.ts'
import { createBridge } from '../../src/core/runtime/bridge.ts'
import { createDangerGuard, safeOwnedSession } from '../../src/security/danger.ts'
import { createAuditor } from '../modules/autotelic/index.ts'
import { setDownloadLimit, setLanFileDirectory, setSsrpMode } from '../../src/core/net/index.ts'
import { BUILTINS } from '../index.ts'
import { ensureDevBuild } from './support.ts'
import { createHttp } from './http.ts'

export const name = 'aurabot'
export const inject = ['agents', 'sessions', 'webServer', 'timer', 'workspaceRegistry', 'attachments', 'systemPrompt', 'llm']

const ROOT = packageRoot
const PKG = (() => {
  try { return JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) } catch (error) { return { version: '?' } }
})()
const VERSION = PKG.version
const STARTED_AT = Date.now()
const PREFIX = '/aurabot/api'

export function apply(ctx) {
  let previousData: string | undefined
  let rolledBack: { snapshotId: string; archivedCurrent: string } | undefined
  let resetError = ''
  try {
    previousData = applyPendingReset()
    rolledBack = applyPendingRollback()
  }
  catch (error) { resetError = error instanceof Error ? error.message : String(error) }
  if (!resetError) { prepareStorage(); resumeSessionOpening(ctx) }
  const debugSwitch = { on: false }
  const logger = createLogger({ dsh: ctx, debugEnabled: () => debugSwitch.on })
  const log = logger.child('core')
  if (resetError) log.error('数据重置未完成：' + resetError)
  if (previousData) log.info('数据已重置，原目录已归档：' + previousData)
  if (rolledBack) log.info('已回滚至历史快照：' + rolledBack.snapshotId + (rolledBack.archivedCurrent ? '（当前数据已自动备份至 ' + rolledBack.archivedCurrent + '）' : ''))
  ensureDevBuild(log)
  const bootId = randomUUID()
  // 核心配置与面板路由就绪前，三条轻量 GET（/panel/bootstrap|pulse|config）回 503 BOOTSTRAPPING。
  let panelCoreReady = false
  // 模块目录尚未就绪时 bootstrap 里 modulesReady=false（面板先画已知入口，占位等确认）。
  let modsReady = false
  // 恢复备份必须在读配置之前：读完配置后内存里的旧状态会写回去
  try {
    const restored = applyPendingRestore()
    if (restored) log.info(`已恢复备份：${restored} 个文件，原来的文件在 backups/ 里留了底`)
  } catch (error) { log.error('恢复备份失败：', error.message) }
  let cfg = loadConfig()
  const migratedSessions = migrateBilibiliSessions(cfg)
  if (migratedSessions !== cfg) cfg = commitConfig(migratedSessions, cfg)
  debugSwitch.on = Boolean(cfg.debug)
  if (cfg.owners.length && !ownerAuthorizationRevision(cfg)) {
    try { cfg = commitConfig(cfg, cfg) }
    catch { log.warn('初始化主人授权记录失败，本次启动使用会话授权') }
  }
  // 全新安装（根目录还没有记忆、会话和流水）：当前人格直接认领根目录。老用户升级要主人在面板里认领。
  if (!dataOwner(cfg) && !hasRootData()) {
    try { cfg = commitConfig({ ...cfg, persona: { ...cfg.persona, dataOwner: safeId(cfg.persona.current) || 'dafeiyu' } }, cfg) }
    catch { log.warn('记录数据归属人格失败，本次启动所有人格共用根目录') }
  }
  let mods = null
  let bridge = null
  // 备份与云备份推送的任务状态声明在顶部：setConfig 里改云备份设置时要提前排定时器
  let backup: ReturnType<typeof registerBackups> | undefined
  // 主动发言出站策略服务，装配在模块之前
  // 已注册的策略源实例（name → policy），给 deliver 的 enginePolicy 解析用
  const getConfig = () => cfg
  const personaMemoryRuntime = createPersonaMemoryRuntime({ getConfig, selfIdOf: chatId => { const room = roomOf(chatId); return room ? botRegistry.get(room.botId, room.platform)?.selfId ?? '' : '' } })
  setLanFileDirectory(() => getConfig().security.lanFileDirectory)
  setDownloadLimit(() => getConfig().files.maxMB * 1024 ** 2)
  setSsrpMode(() => (getConfig().security && getConfig().security.ssrfMode === 'loose' ? 'loose' : 'strict'))
  const secrets = () => {
    registerSecret(cfg.voice?.fishApiKey)
    for (const pool of Object.values(cfg.voice?.keyPools || {})) {
      for (const account of pool.accounts || []) registerSecret(account.apiKey)
    }
    for (const entry of Object.values(cfg.botOverrides?.voice || {})) {
      const vc: Record<string, any> = entry?.config || {}
      registerSecret(vc.fishApiKey)
      registerSecret(vc.volcano?.apiKey)
      registerSecret(vc.minimax?.apiKey)
      registerSecret(vc.breeze?.key)
      registerSecret(vc.breeze?.password)
      for (const pool of Object.values<any>(vc.keyPools || {})) {
        for (const account of pool?.accounts || []) registerSecret(account?.apiKey)
      }
    }
    registerSecret(cfg.imageGen.apiKey); for (const e of cfg.imageGen.fallbacks || []) registerSecret(e.apiKey); registerSecret(cfg.bridge.token); registerSecret(cfg.backup?.remote?.token); registerSecret(cfg.backup?.remote?.webdav?.password) } // backup 令牌/WebDAV 密码也按密钥脱敏（云备份）
  let pluginConfigApplied: Promise<void> = Promise.resolve()
  const setConfig = (next) => {
    const before = cfg
    // 统一提交函数（方案 §2.2）：落盘 + 发布 + configRevision 递增都收敛在 commitConfig 里；
    // 值与已发布配置完全一致时不落盘不递增（面板「只提交没变化字段」回执取接纳时版本）。
    cfg = commitConfig(migrateBilibiliSessions(next), before)
    debugSwitch.on = Boolean(cfg.debug)
    secrets()
    if (bridge && (before.bridge.dshTools !== cfg.bridge.dshTools || before.persona.current !== cfg.persona.current)) bridge.refresh()
    if (mods && (before.enabled !== cfg.enabled || before.safeMode !== cfg.safeMode || JSON.stringify(before.modules) !== JSON.stringify(cfg.modules))) {
      mods.stopDisabled()
      mods.sync().catch(error => log.warn('同步插件启停失败', error.message))
    }
    if (mods && JSON.stringify(before.local) !== JSON.stringify(cfg.local)) refreshLocalServices()
    mods?.emit('config', cfg, before)
    // 声明了 reloadOnConfig 的模块：设置一改就重载，apply 里的 config 才是新的。
    if (mods && before !== cfg) {
      const after = cfg.ext
      pluginConfigApplied = pluginConfigApplied.then(() => mods.reloadOnConfigChange(before.ext, after)).catch(error => log.warn('刷新插件配置失败', error.message))
    }
    if (JSON.stringify(before.backup?.remote) !== JSON.stringify(cfg.backup?.remote)) backup?.scheduleRemoteBackup()
    return cfg
  }
  secrets()
  seedPersonas(true)
  initUsage(() => mods?.services.get('database') ?? null)

  // ---------- 人格与规则：通过提示词变量注入到 Aurabot 的两个 preset ----------
  const variable = (n, fn) => ctx.effect(() => ctx.systemPrompt.variable(n, (...args) => captureSystemPrompt(n, cleanText(fn(...args)))), `aurabot: 变量 ${n}`)
  const rulesOpts = (kind) => (mods ? { off: mods.builtinOff(), extra: mods.rules(kind) } : {})
  // 扩展模块能整段改写人格和规则（同步：提示词变量不能等）
  const rewrite = (event, text, ...args) => { const r = mods ? mods.filterSync(event, text, ...args) : text; return typeof r === 'string' ? r : r === null ? '' : text }
  variable('aurabot_system', () => rewrite('system', aurabotSystemPrompt()))
  variable('aurabot_persona', () => {
    const id = resolvePersonaId(personaNow(cfg))
    return rewrite('persona', currentPersonaText(id) + appearanceBlock(id))
  })
  variable('aurabot_rules_private', () => {
    const base = rewrite('rules', rulesText('private', cfg, rulesOpts('private')), 'private')
    // 危险命令确认开着时补一句：被拦下要如实告诉主人，别绕着写
    return base + (cfg.security && cfg.security.dangerConfirm
      ? '\n【危险命令】终端命令如果被安全策略拦下（删根目录/格式化/关机/下载后直接执行等），把命令原文和原因如实告诉主人，等主人回复「确认」后再重试；不要换一种写法绕过。'
      : '')
  })
  variable('aurabot_rules_social', () => rewrite('rules', rulesText('social', cfg, rulesOpts('social')), 'social'))
  variable('aurabot_rules_group_owner', () => {
    const base = rewrite('rules', rulesText('group-owner', cfg, rulesOpts('group-owner')), 'group-owner')
    return base + (cfg.security && cfg.security.dangerConfirm
      ? '\n【危险命令】终端命令如果被安全策略拦下（删根目录/格式化/关机/下载后直接执行等），把命令原文和原因如实告诉主人，等主人回复「确认」后再重试；群里不做绕过。'
      : '')
  })

  const messageCounts = createMessageCounts(dataDir(), logger.child('stats'))
  const sendEvents = createSendEvents(
    (name, data) => mods?.claim(name, data) ?? Promise.resolve(false),
    (name, data) => { messageCounts.sent(data.elements); mods?.emit(name, data) },
  )
  let hub = null
  let dangerGuard = null // 危险命令确认（security.dangerConfirm 开着才生效）
  let approvalRelay = null
  const directory = createIdentityDirectory(() => { ensureDir(dataDir()); return dataDir('identity.sqlite') }, getConfig,
    owners => setConfig({...getConfig(), owners}))
  const botProfiles = createBotProfiles()
  const pairing = createOwnerPairing(getConfig, setConfig)
  const gateway = createChatGateway({
    directory, ctx, logger, getConfig, personaMemoryRuntime,
    engines: () => engines,
    claimReply: (chat, userId, text) => dangerGuard?.handleReply(chat, userId, text) || approvalRelay?.handleReply(chat, userId, text),
  })
  const { flushOutbox } = gateway
  const { botRegistry, adapterRegistry, pipeline, dispatchInbound, closeQuoteHistory } = createTransport({
    pairing, directory, database: () => mods?.services.get('database'), getConfig, log: logger.child('adapter'),
    speak: async text => { const voice = await tts.speak(text); return typeof voice === 'string' ? voice : String(voice?.file ?? '') },
    emit: (event, payload) => mods?.emit(event, payload),
    hasListeners: event => mods?.hasListeners(event) ?? false,
    emitAsync: (event, data) => mods?.emitAsync(event, data) ?? Promise.resolve(), sendEvents,
    beforeMessage: (bot, message) => {
      if (message.userId !== bot.selfId) messageCounts.stats.bump('received')
      return gateway.beforeMessage(bot, message)
    },
    beforeEvent: (event, data, bot) => mods?.has('chat') ? gateway.beforeEvent(event, data, bot) : undefined,
    respond: session => {
      const claimed = mods?.has('chat') && gateway.respond(session, adapterRegistry)
      return claimed ? claimed.result : mods?.emitAsync('llm', session)
    },
  })
  // 向导首次登录和旧版本只记了适配器实例；拿到实际账号后只迁移一次。
  ctx.effect(() => adapterRegistry.onChange(() => {
    const liveConnections = adapterRegistry.connections()
    void botProfiles.sync(liveConnections)
    const models = cfg.chatModels
    if (!models || !Object.keys(models.pendingBots).length) return
    const pendingBots = { ...models.pendingBots }
    const bots = { ...models.bots }
    let bound = false
    for (const row of liveConnections) {
      const account = botAccountKey(row)
      if (row.status !== 'online' || !account || !Object.hasOwn(pendingBots, row.instance)) continue
      bots[account] ??= pendingBots[row.instance]
      delete pendingBots[row.instance]
      bound = true
    }
    if (bound) setConfig({ ...cfg, chatModels: { ...models, bots, pendingBots } })
  }))
  ctx.effect(() => botRegistry.on('online', bot => mods?.emit('bot/online', bot)))
  ctx.effect(() => botRegistry.on('offline', (bot, reason) => mods?.emit('bot/offline', bot, reason)))
  ctx.effect(() => () => adapterRegistry.stopAll(), 'aurabot: 适配器下线')

  const local = createLocal({ getConfig, log: logger })
  const mutes = () => mods?.services.get('mutes') ?? null
  pipeline.setGrant((session, info) => canDelegate(getConfig(), session, commandKey(info)))

  /**
   * DSH 里能用的所有模型：[{provider, model, name, reasoning}]。
   * reasoning 是 {efforts:[...], default} 或 null（null = 这个模型不支持思考强度，
   * 面板据此把「思考强度」置灰，免得选了之后整轮报错）。
   */
  async function listModels() {
    const catalog = mods?.services.get('llm')?.config?.model
    const out = catalog ? await catalog.list() : await listHostModels(ctx)
    if (out.length) modelCache = out
    return out
  }
  // 最近一次查到的模型列表：按聊天选的模型已经不在 DSH 里了，就退回下一级（同步取，hub 每条消息都要用）
  let modelCache = null
  setTimeout(() => { listModels().catch(() => {}) }, 3000).unref?.()

  // 聊天中枢找表情库、语音时，找的是当时在跑的那个模块；模块关着就当没有
  const use = (id) => mods?.use(id) || null
  const stickersFor = (bot) => {
    const library = () => { const account = bot(); return account?.selfId ? use('stickers')?.of?.(account) : undefined }
    return {
      match: (q) => library()?.match(q) ?? null,
      elementFor: (it) => library()?.elementFor(it) ?? null,
      markUsed: (md5) => library()?.markUsed(md5),
      pickForReply: (t) => library()?.pickForReply(t) ?? null,
      collect: async (el, chatId, current) => library()?.collect(el, chatId, current) ?? { ok: false, reason: '表情包模块关着' },
      library: () => library()?.library() ?? { items: [] },
    }
  }
  const tts = {
    speak: async (text, opts?) => {
      const v = mods?.services.get('voice')
      if (!v?.speak) throw new Error('没有插件提供 voice 服务（语音插件关着？）')
      return v.speak(text, opts)
    },
  }

  const generate = (options: AskModelOptions): Promise<string> => mods.services.require('llm').generate(options)
  ctx.effect(() => setOwnerBots(() => botRegistry.list(), (platform, id) => adapterRegistry.instanceOf(platform, id) === sandboxAdapterId))
  const engines = createChatEngines({
    registry: botRegistry, log: logger.child('chat'), ownerChat: () => ownerRoom(getConfig()),
    create: (bot, scope) => createChatHub({
      bot, scope, resolveBot: (id, platform) => botRegistry.get(id, platform),
      getConfig: () => !cfg.enabled && adapterRegistry.instanceOf(scope.platform, scope.botId) === sandboxAdapterId ? { ...cfg, enabled: true } : cfg,
      local, ctx, logger, stickers: stickersFor(bot), tts, use, mutes, personaMemoryRuntime, generate,
      modules: () => mods, models: () => modelCache, deniedTools: () => bridge?.deniedTools() || [],
    }),
  })
  hub = engines.router
  void migrateSessionTitles(ctx, getConfig, log).catch(error => log.warn('迁移会话标题失败：' + error.message))
  ctx.on('llm/stream', sessionStreamProxy(id => hub.chatOfSession(id), id => ctx.sessions?.get(id)?.header?.parentSession))
  const http = createHttp({ ctx, getConfig, log, prefix: PREFIX, getMods: () => mods })
  const { send, readBody, readRaw, query, answer, route, panelBlocked, adminHostBlocked, csrfBlocked, isLoopbackAddr } = http
  const { outbound, wirePolicySources, deliverModule } = createOutboundRuntime({ getConfig, logger, hub, use })

  // ---------- 模块 ----------
  const core = {
    hub, local, mutes, logger, bridge: null as unknown,
    // S0：v2 发送面。ctx.bots[0] / ctx.bots.get('号') / ctx.bots.list()
    bots: createBotsAccessor(botRegistry),
    canReadMedia: (bot, message) => checkAllowed(getConfig(), {
      kind: message.type, groupId: message.channelId, userId: message.userId, platform: bot.platform, botId: bot.id,
    }).allowed,
    // S5：入站管线（ctx.middleware / ctx.command 挂在这上面）
    pipeline,
    // S8：适配器插件化。插件调 ctx.adapter(spec, config) 就能挂一个平台上来
    adapters: {
      start: (spec, config, signal?: AbortSignal, instance?: string, scoped?: boolean) => adapterRegistry.start(spec, config, signal, instance, scoped),
      list: () => adapterRegistry.list(),
      connections: () => adapterRegistry.connections(),
    },
    root: ROOT,
    // 模块经 api.proactive 访问出站治理面（modules.js 里读它）
    outbound,
    ask: generate,
    // 模块侧的 ctx.tts：文字转语音，`<voice>文字</voice>` 和主动发语音都走它
    tts,
    listModels,
    defaultModel: () => defaultModel(ctx, { model: {} }),
    http: { body: readBody, raw: readRaw, query, send },
    media: createMediaAccess({ root: ROOT, use, config: getConfig }),
    identity: { owner: () => String(ownerId(cfg) || '') },
    personas: {
      list: listPersonas, read: readPersona, current: () => currentPersonaText(cfg.persona.current),
      look: (sessionId) => {
        const id = resolvePersonaId((sessionId && hub.personaOf(sessionId)) || personaNow(cfg))
        const references = id ? lookReferences(id, { lazy: true }) : []
        return { get image() { return references[0]?.image || null }, references, appearance: id ? readLook(id).appearance : '' }
      },
    },
    getConfig,
    // 下面几个由装配过程回填：模块/桥/守卫要读，属于运行期挂载位，不在初始字面量里。
    modules: undefined as unknown,
    dangerGuard: undefined as unknown,
    autotelicAudit: undefined as unknown,
    autotelicAuditOn: false,
  }
  const dialogue = createDialogue({
    isOwner: session => session.authority >= 4 && directory.authority({platform:session.platform, botId:session.bot.id}, session) >= 4,
    tools: where => mods.buildTools(where, true),
    generate: (prompt, turn) => generate({ ...prompt, module: 'chat', turn }),
  })
  mods = createModules({ ctx, core, deliverModule, chatLog: createPluginJournal(hub), getConfig, setConfig, logger, version: VERSION,
    builtins: BUILTINS, personaMemoryRuntime, initialServices: { dialogue, 'room-timeline': engines.timeline, 'identity-directory': directory, 'bot-profiles': botProfiles, 'log-stream': logger, 'local-scripts': local } })
  const mediaServices = localMediaServices(local, getConfig)
  function refreshLocalServices() {
    // Keep existing configuration readers in sync with the files used for dispatch.
    for (const { slot, name, service } of mediaServices) {
      const active = local.active(slot)
      cfg.local[slot] = active
      mods.services.setOverride(name, active ? service : null)
    }
  }
  ctx.effect(() => local.watch(refreshLocalServices), 'aurabot: 自定义脚本目录')
  refreshLocalServices()
  bridge = createBridge({ ctx, getConfig, setConfig, hub, mods, log: logger.child('bridge'), version: String(VERSION), apiVersion: API_VERSION, overview: () => overview(), resolveBot: (id, platform) => botRegistry.get(id, platform) })
  core.bridge = bridge
  core.modules = mods
  const qqScans = qqScanSessions()
  const biliScans = qqScanSessions(startBiliQr, biliQrFailureMessage)
  const configuredConnections = registerConnectionRoutes({ pairing, http, mods, adapterRegistry, botProfiles, getConfig, setConfig, qqScans, biliScans, onReloadError: error => log.warn('重试平台连接失败', error.message) })
  mods.services.provide('bot-connections', { list: () => connectionRows(Boolean(cfg.enabled), configuredConnections()) })
  registerBootstrap({ getConfig, connections: configuredConnections, mods, coreIsReady: () => panelCoreReady, http, bootId, VERSION, areModulesReady: () => modsReady, adapterRegistry })
  // 配置已加载、上述路由已注册：之后轻量读接口直接回 200（503 只覆盖装配早期）。
  panelCoreReady = true

  // 模块还没起来，先做一次（建立预算域/主人快照）；模块启动后会再调一次
  wirePolicySources()
  // 危险命令确认（可选保护）：DSH 在真正执行终端工具前会走 tools/pre-execute；
  // 这里只拦 bash / pwsh 的危险命令，其它工具和普通命令原样放行。
  dangerGuard = createDangerGuard({
    getConfig,
    log: logger.child('危险命令'),
    deliver: (chatId, text) => hub.sendText(chatId, text),
    chatOfSession: (sessionId) => { try { return hub.chatOfSession?.(sessionId) || '' } catch (error) { return '' } },
    // tools/pre-execute 是进程级的，同一个 DSH 里主人自己开的会话也会走到这里；那些会话不归这个守卫管
    // 判断不出来（hub.isOwnedSession 缺失 / 抛错）时 safeOwnedSession 返回 true，走原 deny 逻辑；
    // 只有明确 false（宿主自己的 GUI/CLI 会话）才放行给 DSH 自己的权限系统，别在异常时 fail-open。
    isOwnedSession: safeOwnedSession(typeof hub?.isOwnedSession === 'function' ? (sessionId) => hub.isOwnedSession(sessionId) : null),
  })
  core.dangerGuard = dangerGuard
  approvalRelay = createApprovalRelay({
    getConfig,
    deliver: (chatId, text) => hub.sendText(chatId, text),
    chatOfSession: (id) => hub.chatOfSession(id),
    // 等主人回复「确认」多久：可配置（config.approvalTimeoutSec，秒），默认 5 分钟
    timeoutMs: (Number(getConfig().approvalTimeoutSec) || 300) * 1000,
    log,
  })
  ctx.effect(() => {
    let off = null
    try { off = ctx.on('approval/request', (request, next) => approvalRelay.onRequest(request, next)) } catch (error) { log.debug('挂审批应答失败：', error.message) }
    return () => { try { if (typeof off === 'function') off() } catch (error) {} }
  }, 'aurabot: QQ 审批')
  ctx.effect(() => {
    let off = null
    try { off = ctx.on('tools/pre-execute', (exec, next) => dangerGuard.preExecute(exec, next)) } catch (error) { log.debug('挂危险命令确认失败：', error.message) }
    return () => { try { if (typeof off === 'function') off() } catch (error) {} }
  }, 'aurabot: 危险命令确认')

  // ---------- 自驱引擎审计----------
  // 「她可以骗主人，但不能骗账本」：她（system:autotelic* 会话）的工具调用全量机械落盘（哈希链）。
  // 三条硬规矩：只记录不放行（永远 return next()）；异步入队绝不同步写盘（pre-execute 是进程级
  // waterfall，同步写会拖住主人 GUI 里的工具调用）；失败静默（审计挂了不能影响正常聊天）。
  // 过滤口径：isOwnedSession() 且 chatOfSession 以 system:autotelic 开头，两个条件都要——
  // 主人 GUI 会话、QQ 私聊、群聊里的调用一律不进她的账本。模块侧经 core.autotelicAuditOn 得知已接线。
  const autotelicAudit = createAuditor({
    dir: dataDir('modules-data', 'autotelic', 'audit'), // host 侧拿不到模块 api，要自己带上 modules-data/autotelic 前缀
    chatOfSession: (sessionId) => { try { return hub.chatOfSession?.(sessionId) || '' } catch (error) { return '' } },
    isOwnedSession: safeOwnedSession(typeof hub?.isOwnedSession === 'function' ? (sessionId) => hub.isOwnedSession(sessionId) : null),
    // 写工具只许写她自己的数据目录（2026-11-05 真机审计实证：她确实用 edit/write 改自己的 notes，
    // 属于预期用法，所以不封工具、只封路径；框架代码 src/ 一律不许动）
    ownRoot: dataDir('modules-data', 'autotelic'),
    log: logger.child('自驱审计'),
  })
  core.autotelicAuditOn = true
  mods.services.provide('autotelic-audit', autotelicAudit)
  mods.services.provide('session-authority', {
    read: directory.authority,
    accepts: (scope: { platform: string; botId: string }, message: Parameters<typeof acceptsInbound>[2]) =>
      acceptsInbound(getConfig().inboundAccess, { platform: scope.platform, id: scope.botId }, message),
  })
  mods.services.provide('modules', { list: () => mods.summarizeModules().modules })
  ctx.effect(() => {
    let off = null
    try { off = ctx.on('tools/pre-execute', (exec, next) => autotelicAudit.preExecute(exec, next)) } catch (error) { log.debug('挂自驱审计失败：', error.message) }
    return () => { try { if (typeof off === 'function') off() } catch (error) {} }
  }, 'aurabot: 自驱审计（工具意图）')
  ctx.effect(() => { try { core.autotelicAudit = autotelicAudit } catch {} return () => { autotelicAudit.dispose().catch(() => {}) } }, 'aurabot: 自驱审计（卸载冲账）')

  let unloaded = false
  const community = createCommunity({
    mods, getConfig, setConfig, log: logger.child('modules'), version: VERSION,
    httpTransport: () => mods.services.get('http')?.transport?.('market', 'market', '模块市场')
      ?? { fetcher: fetch, mirrors: proxyOptions(getConfig().github) },
  })
  mods.listen('bot/online', () => flushOutbox())
  const booted = mods.boot()
  booted.then(() => { modsReady = true /* 模块目录就绪：bootstrap 的 modulesReady 转 true */ }).catch(() => {})
  booted.then(() => { if (getConfig().debug) hub.ensureDebugSession().catch((error) => log.warn('建调试会话失败：', error.message)) }).catch(() => {})
  // 模块起来之后再把策略源接上（此时 use('speakup') / use('purpose') 才拿得到实例）
  booted.then(() => wirePolicySources()).catch((error) => logger.child('出站策略').warn('策略源接线上失败：', error && error.message))
  booted.then(async () => {
      // 恢复备份后把市场模块装回来；没装上的留着，下次启动再试
      const left = []
      for (const id of pendingModules()) {
        if (unloaded) return
        const r = await community.install(id) as { ok?: boolean; message?: string }
        if (!r.ok && !/自己的文件夹/.test(r.message)) { left.push(id); log.warn(`恢复模块「${id}」没装上，下次启动再试：`, r.message) }
      }
      if (!unloaded) setPendingModules(left)
    }).catch((error) => log.warn('恢复模块失败：', error.message))
  booted.then(() => { if (!unloaded) bridge.refresh() })
  const { relay: noticeRelay, workspaceList, notifyApproval, noticeQuestion } = registerNoticeHandling({ ctx, getConfig, log, hub, approvalRelay })

  // ---------- 盯会话：一轮结束就发回 QQ ----------
  ctx.effect(() => {
    const off = ctx.on('session/event', (session, event) => {
      try {
        hub.onSessionEvent(session, event)
      } catch (error) {
        log.warn('会话事件处理出错：', error.message)
      }
      // 自驱审计补记「结果」（pre-execute 只拿得到意图；tool/* 事件来了就记一条 outcome，失败静默）
      try { autotelicAudit.onSessionEvent(session, event) } catch (error) { log.debug?.('自驱审计补记失败：', error.message) }
      // 审批请求顺手通知到主人私聊（只通知，不代答）
      if (event && event.type === 'approval/asked') notifyApproval(session, event)
      // 主人已经点过了：把还在缓冲里的那条撤掉，别等人点完才提醒
      if (event && event.type === 'approval/decided') { try { noticeRelay?.cancel(String(event.data?.id || '')) } catch (error) {} }
      // 她弹选择（ask_user_question）：从工具调用事件里认，答完再撤
      if (event && (event.type === 'tool/call' || event.type === 'tool/result')) noticeQuestion(session, event)
    })
    return () => { try { if (typeof off === 'function') off() } catch (error) {} }
  }, 'aurabot: 盯会话')

  ctx.effect(() => () => {
    unloaded = true
    qqScans.dispose()
    biliScans.dispose()
    backup?.dispose()
    noticeRelay.dispose()
    dangerGuard?.dispose()
    approvalRelay?.dispose()
    closeQuoteHistory()
    messageCounts.stats.save(true)
    directory.close()
    hub.dispose()
    const usageClosed = closeUsage()
    bridge.dispose()
    return Promise.all([usageClosed, mods.shutdown()])
  }, 'aurabot: 收尾')

  // ---------- 面板接口 ----------
  async function overview(includeDiagnostics = true) {
    const memory = use('memory')
    const connections = connectionRows(Boolean(cfg.enabled), configuredConnections())
    const moodState = use('mood')?.state?.() ?? { value: 0, label: '心情模块关着', reason: '', history: [] }
    const { history: _moodHistory, ...moodSummary } = moodState
    const moodBots = use('mood')?.listBots?.(connections) ?? []
    return {
      ok: true,
      version: VERSION,
      startedAt: STARTED_AT,
      apiVersion: API_VERSION,
      config: publicConfig(cfg, mods?.fields),
      connections,
      faceMaps: adapterRegistry.connections().filter(row => row.status === 'online' && mods?.services.has(faceService(row.platform, row.instance))).map(row => {
        const [moduleId, instance] = row.instance.split('@')
        return { label: row.nickname || row.selfId || row.id, platform: row.platform, route: '/ext/' + moduleId + (instance ? '/i/' + instance : '') + '/faces' }
      }),
      problem: connectionProblem(),
      stats: { ...messageCounts.stats.value, errors: hub.stats().errors || 0 },
      // 模块关着时给个空壳，面板照常显示
      mood: moodSummary,
      moodBots,
      stickers: { count: use('stickers')?.count?.() ?? 0 },
      // 今日次数改读目的引擎（主动搭话已并入 purpose；speakup 策略源不再注册）
      speakUp: use('purpose')?.state?.() ?? { count: 0 },
      purpose: purposeOverview(),
      memory: { lastConsolidate: memory?.lastConsolidate?.() ?? 0 },
      avatar: avatarInfo(),
      voice: { edgeInstalled: use('voice')?.edgeInstalled?.() ?? false },
      ...(includeDiagnostics && { song: use('song')?.status?.() ?? null }),
      sessions: hub.sessions(),
      sessionHealth: hub.sessionHealth(),
      workspaceDir: workspaceDirOf(cfg),
      workspaceReal: realWorkspace(workspaceDirOf(cfg)),
      personas: listPersonas(),
      persona: { current: cfg.persona.current, dataOwner: dataOwner(cfg), claimPending: claimPending(cfg) },
      modules: mods.status(),
      bridge: { dshTools: cfg.bridge.dshTools, http: cfg.bridge.http, hasToken: Boolean(cfg.bridge.token), tools: bridge.deniedTools(), toolsService: Boolean(ctx.get?.('tools')) },
    }
  }

  // ---------- 面板：目的机制聚合 ----------
  // 面板令牌脱敏：任何 32 位以上的十六进制串（如 bridge token）只留尾 4 位。
  const HEX_RE = /[0-9a-f]{32,}/gi
  function redactTokens(value) {
    const walk = (v) => typeof v === 'string' ? v.replace(HEX_RE, (m) => '（已脱敏…' + m.slice(-4) + '）')
      : Array.isArray(v) ? v.map(walk)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => /token|secret/i.test(k) && typeof x === 'string' && x ? [k, '（已脱敏…' + String(x).slice(-4) + '）'] : [k, walk(x)]))
      : v
    return walk(value)
  }
  // 「目的引擎」聚合：purpose 是默认关的独立内置模块，没开时 available=false，面板显示引导文案，不报错。
  // 安静时段真相 = speakUp 醒着窗口（与 purpose/module.js 的 purposeConfig 派生保持一致）。
  function purposeOverview(target?: import('../../src/core/pipeline/target.ts').Target) {
    const pu = use('purpose')
    const account = target && pu?.settings?.(target)
    const ext: Record<string, any> = account ?? ((cfg.ext && cfg.ext.purpose) || {})
    const sp: Record<string, any> = account ?? cfg.speakUp ?? {}
    // 醒着窗口的读法与 purposeConfig 对齐（ext.purpose 覆写位优先、speakUp 兜底），
    // 键仍冻结在 speakUp.awake*，只是概览展示别再绕过覆写位。
    const awakeFrom = Number.isFinite(ext.awakeFrom) ? ext.awakeFrom : (Number.isFinite(sp.awakeFrom) ? sp.awakeFrom : 8)
    const awakeTo = Number.isFinite(ext.awakeTo) ? ext.awakeTo : (Number.isFinite(sp.awakeTo) ? sp.awakeTo : 23)
    const quiet = quietWindowOf(awakeFrom, awakeTo)
    const state = pu?.state?.(target)
    return {
      available: typeof pu?.status === 'function',
      enabled: target ? Boolean(account?.enabled) : Boolean(pu),
      targets: pu?.targets?.() ?? [],
      status: pu?.status?.(target) ?? null,
      count: state?.count ?? 0,
      reminders: state?.reminders ?? [],
      pacing: ['conservative', 'default', 'active'].includes(ext.pacing) ? ext.pacing : 'default',
      scoringModel: ext.scoringModel && ext.scoringModel.provider && ext.scoringModel.model
        ? { provider: ext.scoringModel.provider, model: ext.scoringModel.model, reasoningEffort: ext.scoringModel.reasoningEffort || '' }
        : null,
      quietStart: quiet.quietStart,
      quietEnd: quiet.quietEnd,
      dailyMax: Number.isFinite(ext.maxPerDay) ? ext.maxPerDay : (Number.isFinite(sp.maxPerDay) ? sp.maxPerDay : null),
      awakeFrom,
      awakeTo,
    }
  }

  route('/state', async () => overview())
  route('/panel/state', () => overview(false))
  // token 用量与花费：今日 / 昨日 / 近 7 天 / 近 30 天，各带模块明细
  // ?range=today|yesterday|7|30|all —— 面板点哪张指标卡就按哪个区间出明细
  route('/usage', async req => {
    const { range, from, to } = query(req)
    try { return { ok: true, ...await usageReport({ range, from, to }) } }
    catch (error) { return { ok: false, message: error instanceof RangeError ? error.message : '用量暂时无法读取' } }
  })
  registerConfigRoutes({ listener:consoleListener(ctx,log), bootId, resetError, archiveSessions: async () => {
    await pauseSessionOpening(ctx)
    await archiveMappedSessions(
      ctx.workspaceRegistry || ctx.get('workspaceRegistry'),
      ctx.get('subagents'),
      {
        workspaceDirs: allWorkspaceDirsOf(getConfig()),
        workspaceTitles: [WORKSPACE_TITLE, TOOL_WORKSPACE_TITLE, 'Aurabot'],
      },
    )
  }, resumeSessions: () => resumeSessionOpening(ctx), restart: typeof ctx.fiber?.restart === 'function' ? () => ctx.fiber.restart() : undefined, http, waitPlugins: () => pluginConfigApplied, getConfig, setConfig, mods, log, hub, overview: () => overview(false), connections: () => adapterRegistry.connections() })

  route('/debug/session', async () => {
    try {
      return await hub.ensureDebugSession()
    } catch (error) {
      return { ok: false, message: error.message }
    }
  })

  route('/debug/say', async (req) => {
    const b = await readBody(req)
    try {
      return await hub.debugSay(String(b.text || ''))
    } catch (error) {
      return { ok: false, message: error.message }
    }
  })

  registerDebugRoutes(http, pipeline, adapterRegistry, dispatchInbound, () => getConfig().inboundAccess, message => log.error(message))
  registerActivityRoutes({ http, purposeOverview, getModels: () => modelCache, use, redactTokens, workspaceList, setConfig, getConfig, mods, log })
  registerOutboundPolicyRoutes({ http, getConfig, setConfig, outbound, log })
  registerPermissionRoutes({ http, logger, pipeline, directory, getConfig, setConfig, bots: botRegistry })
  registerUpdateRoutes({ PKG, log, getConfig, http, ROOT, VERSION })
  const { connectionProblem } = registerDiagnostics({ http, getConfig, connections: () => adapterRegistry.connections(), mods, hub })

  // 本地接口
  const openFolder = (dir) => {
    mkdirSync(dir, { recursive: true })
    const opener = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open'
    // 子进程起不来是以 error 事件抛的，没人听就是未捕获异常，会把 DSH 整个带走
    return new Promise((resolve) => {
      const child = spawn(opener, [resolvePath(dir)], { detached: true, stdio: 'ignore', windowsHide: false })
      child.once('error', (error) => resolve({ ok: false, message: `打不开文件夹：${dir}（${error.message}）` }))
      child.once('spawn', () => { child.unref(); resolve({ ok: true, message: `已请求打开 ${dir}` }) })
    })
  }
  registerPersonaRoutes({ http, ctx, generate, getConfig, bridge, use, hub, setConfig, log, community, openFolder })

  route('/permissions/groups', async () => {
    const groups = await Promise.all(cfg.allow.groups.map(async groupId => ({ groupId, name: await hub.groupName(groupId) })))
    return { ok: true, groups }
  })
  backup = registerBackups({ database:()=>mods?.services.get('database'),http, VERSION, getConfig, log, openFolder, isUnloaded: () => unloaded, setConfig })
  registerLocalRoutes({ http, local, openFolder, getConfig })
  registerContributors({ http, log })
  registerModuleRoutes({ http, mods, getConfig, community, setConfig, log, openFolder, hub, pipeline })
  registerBridgeRoutes({ http, getConfig, bridge })
  registerModelRoutes({ http, listModels, generate, getConfig })
  const { avatarInfo } = registerAvatarRoutes({ http, ROOT, log })

  backup?.scheduleRemoteBackup() // 云备份：到点自动打包推送（配置里关着就是空操作）
  log.info(`Aurabot v${VERSION} 已加载｜总开关 ${cfg.enabled ? '开' : '关'}｜工作区 ${workspaceDirOf(cfg)}`)

  return {
    hub, bots: botRegistry, getConfig, setConfig, logger, modules: mods, bridge, ready: booted,
    get stickers() { return use('stickers') },
    get mood() { return use('mood') },
    get memory() { return use('memory') },
  }
}
