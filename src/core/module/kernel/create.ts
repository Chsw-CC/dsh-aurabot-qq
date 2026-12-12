import { sandboxAdapterId } from '../../bot/sandbox.ts'
import { changedInputs, reloadLine } from '../../support/log/dev-reload.ts'
import { dependencyEntries } from '../dependency-declaration.ts'
import { applicationServices, bindApplication, linkServices } from '../context/application.ts'
import { Context as RuntimeContext } from '../context/runtime.ts'
import { RegistrationConflict } from '../conflict.ts'
import { instanceSettings } from '../../config/plugin-settings.ts'
import { storageRoot } from '../../store/layout.ts'
import { observeService } from '../../service/observe.ts'
import { serviceHealth } from './service-health.ts'
import { ModuleRoutes } from './routes.ts'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  renameSync,
  rmSync,
  watch,
} from 'node:fs'
import { writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createPluginContext } from '../context/plugin-context.ts'
import { matchesPluginFilter } from '../filter.ts'
import { isSchema, Schema, schemaDefaults, schemaToSettings } from '../../config/shape/schema.ts'
import { h } from '../../message/element/element.ts'
;(globalThis as { h?: typeof h }).h ??= h
;(globalThis as { Schema?: typeof Schema }).Schema ??= Schema
import { readManifest, entryOf as entryOfManifest } from '../manifest.ts'
import { join, relative, resolve, isAbsolute, sep } from 'node:path'
import { dataDir } from '../../store/index.ts'
import type { SettingsField } from '../../config/shape/schema.ts'
import { PERSONA_MEMORY_MODULE } from '../privileged.ts'

interface StartOptions {
  replaces?: any

  instance?: string
  [key: string]: any
}
type StopOptions = Partial<Record<'quiet', any>>
type RemoveModuleOptions = Partial<Record<'purge', any>>

export * from '../loader.ts'
import {
  buildDevelopmentPanel,
  developmentPlugins,
  linkedRepository,
  panelEntry,
} from '../dev-repositories.ts'
import { createImporter } from '../importer.ts'
import { createPlugin } from '../scaffold.ts'
export * from '../governance.ts'
import {
  INSTANCE_RE,
  BUILTIN_DIR,
  API_VERSION,
  instanceKey,
  SNAP,
  scanUser as scanDirectory,
  userDir,
  ID_RE,
  idDir,
} from '../loader.ts'
import type { ModuleDef, ModuleRecord, ModuleError, UserModule } from '../loader.ts'

export * from './util.ts'
import { createApi } from './api.ts'
import {
  canRunWithSettings,
  missingRequiredFields,
  normalizeBotOverrideEdit,
  normalizePluginEdit,
  PluginConfigError,
} from './settings.ts'
import { configForBot, type BotOverrideTable, type BotRef } from '../../config/bot-overrides.ts'
import type { BotScopeMatcher } from '../context/bot-scope.ts'
import { isObj, type RawConfig } from '../../config/state/shared.ts'
import { createDocs } from './docs.ts'
import { createModuleEvents } from './events.ts'
import { runCommandTool } from './command-tool.ts'
import { createContributions } from './contributions.ts'
import { createModuleCatalog } from './catalog.ts'
import { loadDefinition } from './definition.ts'
import { createAdapterCatalog } from './adapters.ts'
import { trackDependencies } from './dependencies.ts'
import { toolService } from '../tool-definition.ts'
import { ServiceError, ServiceRegistry } from '../../service/registry.ts'

export function createModules({
  ctx,
  core,
  getConfig,
  setConfig,
  logger,
  version,
  builtins,
  personaMemoryRuntime,
  deliverModule = undefined,
  chatLog = undefined,
  initialServices = {},
}) {
  const log = logger.child('modules')
  const devDir = process.env.AURABOT_DEV === '1' && process.env.AURABOT_DEV_PLUGINS
  const roots = devDir ? [userDir(), devDir] : [userDir()]
  const linked = devDir ? linkedRepository(process.env.AURABOT_DEV_REPOSITORY || '') : undefined
  if (linked && !linked.modules.startsWith(devDir + sep)) roots.push(linked.modules)
  const importer = createImporter(...roots)
  function scanUser() {
    const users = scanDirectory()
    if (!devDir) return users
    const reserved = new Set([...builtinDefs.keys(), ...users.map((source) => source.id)])
    for (const source of developmentPlugins(devDir, linked)) {
      if (reserved.has(source.id)) continue
      reserved.add(source.id)
      users.push({ ...source, localDevelopment: true })
    }
    return users
  }
  const builtinDefs = new Map<string, ModuleDef>(
    (builtins as ModuleDef[]).map((d) => [d.id, prepareDef(d)]),
  )
  const fields = new Map<string, SettingsField[]>()
  for (const [id, def] of builtinDefs) {
    if (isSchema(def.config)) fields.set(id, schemaToSettings(def.config))
  }
  const definitions = new Map<string, ModuleDef>()
  const live = new Map<string, ModuleRecord>()
  const errors = new Map<string, ModuleError>()
  const routes = new ModuleRoutes()
  const pages = new Map()
  const views = new WeakMap<ModuleRecord, WeakMap<object, Map<string, object>>>()
  const localProviders = {
    transcribe: 'asr',
    convertSpeech: 'song',
    generateVideo: 'video',
    generateImage: 'imagegen',
    tts: 'voice',
  }
  const services = new ServiceRegistry((name, provider, impl) => {
    const key = provider ?? localProviders[name] ?? name
    const rec = live.get(key)
    if (!rec || (rec.def.kind !== 'service' && !rec.exports?.testService)) return impl
    let instances = views.get(rec)
    if (!instances) views.set(rec, (instances = new WeakMap()))
    let names = instances.get(impl)
    if (!names) instances.set(impl, (names = new Map()))
    if (!names.has(name))
      names.set(
        name,
        observeService(impl, name, () => probes.begin(key, rec)),
      )
    return names.get(name)
  })
  services.provide('tools', toolService, '@core')
  for (const [name, service] of Object.entries(initialServices))
    services.provide(name, service, '@core')
  const hostContext = new RuntimeContext()
  const unbind = core.pipeline && bindApplication(core.pipeline, hostContext)
  void hostContext.start().catch((error) => log.warn(String(error)))
  const unlinkServices = linkServices(hostContext, services)
  const events = createModuleEvents(note)
  const { emit, emitAsync, claim, filter, filterSync } = events
  const revisions = new Map()

  let generation = 0

  let navigationRevisionCounter = 0
  const bumpNavigation = () => {
    navigationRevisionCounter++
  }
  const userSeen = new Map()

  const instanceSeen = new Map()
  let watching = null
  const watchers: ReturnType<typeof watch>[] = []
  let pendingSync = null
  let disposed = false
  const availableServices = applicationServices(hostContext)
  const dependencies = trackDependencies(availableServices, live, errors, stop, sync, (error) =>
    log.warn(String(error)),
  )

  const coreModules = new Set([
    'chat-tools',
    'image-recovery',
    'voice',
    'mood',
    'memory',
    'persona',
    'chat',
    'llm',
    'stickers',
    'purpose',
    'autotelic',
    sandboxAdapterId,
  ])
  const externalAdapter = (def?: { id?: string; kind?: string }) =>
    def?.kind === 'adapter' && def.id !== sandboxAdapterId
  const pausedAdapter = (def?: { id?: string; kind?: string }) =>
    getConfig().enabled === false && externalAdapter(def)
  const modCfg = (id: string) => {
    const builtin = builtinDefs.get(id)
    const local = installed.get(id)
    const databaseDriver = local?.manifest?.kind === 'service' && /\/database-/.test(id)
    return {
      enabled: builtin
        ? !externalAdapter(builtin)
        : local?.localDevelopment === true && !databaseDriver,
      ...getConfig().modules?.[id],
      ...(builtin?.kind === 'adapter' && { removed: false }),
      ...(coreModules.has(id) && { enabled: true, removed: false }),
    }
  }
  const isEnabled = (id) =>
    !['shangxueink/commands', 'aureth-labs/hello'].includes(id) &&
    modCfg(id).enabled !== false &&
    !modCfg(id).removed
  const isUserOn = () => !getConfig().safeMode
  const installed = new Map<string, UserModule>()
  const inspected = new Map<string, { def: ModuleDef; file: string; stamp: string }>()

  function installedDefinition(id: string, source?: UserModule): ModuleDef {
    const builtin = builtinDefs.get(id)
    if (source && !(builtin && (modCfg(id).useBuiltin || !isUserOn()))) {
      return inspected.get(id)?.def ?? { ...source.manifest, id }
    }
    return builtin ?? { id }
  }

  const adapterCatalog = createAdapterCatalog(
    builtinDefs,
    live,
    installed,
    isUserOn,
    (id) => Boolean(modCfg(id).useBuiltin),
    (id) => Boolean(modCfg(id).removed),
  )
  const instancesOf = (id) => {
    const raw = getConfig().ext?.[id]?.instances
    if (!Array.isArray(raw)) return []
    const seen = new Set()
    const out = []
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue
      const name = String(item.id ?? item.name ?? '').trim()
      if (!INSTANCE_RE.test(name) || seen.has(name)) continue
      seen.add(name)
      out.push({
        id: name,
        label: String(item.label ?? '').trim(),
        enabled: item.enabled !== false,
        config: item.config && typeof item.config === 'object' ? item.config : {},
      })
    }
    return out
  }

  const hasModule = (id) => {
    if (live.has(id)) return true
    for (const rec of live.values()) if (rec.moduleId === id) return true
    return false
  }

  const routesAtRoot = (id) => builtinDefs.has(id) && !externalAdapter(builtinDefs.get(id))

  const healthListeners = new Set<() => void>()
  let healthRevision = 0
  const probes = serviceHealth(
    live,
    getConfig,
    () => {
      healthRevision++
      bumpNavigation()
      for (const notify of healthListeners) notify()
    },
    join(storageRoot(), 'mappings', 'service-health.json'),
    (error) => log.warn('服务状态映射未保存', error),
  )
  const testedOnEnable = new WeakSet<ModuleRecord>()
  function testEnabledServices(before, after) {
    const enabled = (config, rec) =>
      config.modules?.[rec.moduleId]?.enabled !== false &&
      (!rec.instance ||
        config.ext?.[rec.moduleId]?.instances?.some(
          (item) => item.id === rec.instance && item.enabled !== false,
        ))
    for (const [id, rec] of live) {
      if (enabled(before, rec) || !enabled(after, rec) || testedOnEnable.has(rec)) continue
      if (!rec.exports?.testService && !rec.exports?.serviceReady) continue
      testedOnEnable.add(rec)
      void probes.test(id)
    }
  }
  async function healthUpdates(after: number, signal?: AbortSignal) {
    if (after === healthRevision && !disposed && !signal?.aborted)
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer)
          healthListeners.delete(done)
          signal?.removeEventListener('abort', done)
          resolve()
        }
        const timer = setTimeout(done, 15000)
        healthListeners.add(done)
        signal?.addEventListener('abort', done, { once: true })
      })
    const entries =
      after === healthRevision
        ? undefined
        : Object.fromEntries(
            [...live.keys()].flatMap((id) => {
              const state = probes.state(id)
              return state
                ? [
                    [
                      id,
                      {
                        serviceState: state,
                        serviceError: probes.reason(id) || '',
                      },
                    ],
                  ]
                : []
            }),
          )
    return { revision: healthRevision, entries }
  }
  const {
    toolCatalog,
    registeredNames,
    registeredToolNames,
    validateTools,
    buildTools,
    chatTools,
    toolCounts,
    contextFor,
    addTurnReminder,
    clearTurnReminders,
    rules,
    dshTools,
  } = createContributions(live, getConfig, rejectConflict, note)
  const { status, summarizeModules } = createModuleCatalog({
    registeredToolNames,
    installedDefinition,
    panelFile,
    serviceState: probes.state,
    serviceError: probes.reason,
    live,
    errors,
    routes,
    userSeen,
    installed,
    builtinDefs,
    discover: scanUser,
    modCfg,
    isCoreModule: (id) => coreModules.has(id),
    isUserOn,
    routesAtRoot,
    revision: () => navigationRevisionCounter,
    commandsOf: (id) =>
      (core.pipeline?.list?.(undefined, id) ?? [])
        .filter((c) => c.module === id.split('@')[0])
        .map((c) => c.name),
  })
  const commands = () => core.pipeline?.list?.() ?? []

  const botScopeDisposers = new Set<(matcher?: BotScopeMatcher) => void>()
  const registerScopeDisposer = (fn: (matcher?: BotScopeMatcher) => void) => {
    botScopeDisposers.add(fn)
    return () => {
      botScopeDisposers.delete(fn)
    }
  }
  const disposeBotScopes = (matcher?: BotScopeMatcher) => {
    for (const fn of [...botScopeDisposers]) {
      try {
        fn(matcher)
      } catch {}
    }
  }
  const apiOf = createApi({
    logger,
    core,
    chatLog,
    deliverModule,
    getConfig,
    setConfig,
    version,
    live,
    routes,
    subscribe: events.subscribe,
    builtinDefs,
    personaMemoryRuntime,
    isDisposed: () => disposed,
    note,
    cleanup,
    remove,
    exportsOf,
    hasModule,
    routesAtRoot,
    emit: (event, ...args) => emit(event, ...args),
    isEnabled,
    isUserOn,
    ctx,
    registerScopeDisposer,
    addTurnReminder,
  })
  const makeApi = (id: string, source: string, rec: ModuleRecord) => apiOf(id, source, rec)

  const pageDisposers = new Map<string, () => void>()
  function registerPage(rec: ModuleRecord, page: any, onRemove?: () => void) {
    const path = '/' + String(page?.path || '').replace(/^\/+/, '')
    if (path === '/')
      throw new Error('ctx.page 需要 path，例如 { path: "/sandbox", name: "聊天沙盒" }')
    const current = pages.get(path)
    if (current && current.id !== rec.key && live.has(current.id))
      throw new Error(`页面 ${path} 已经被模块「${current.id}」注册`)
    const prefix = rec.instance
      ? `/ext/${rec.moduleId}/i/${rec.instance}`
      : routesAtRoot(rec.moduleId)
        ? ''
        : `/ext/${rec.moduleId}`
    const item = {
      id: rec.key,
      moduleId: rec.moduleId,
      followConsoleNetwork: page.followConsoleNetwork === true,
      path,
      name: String(page.name || path),
      icon: String(page.icon || ''),
      order: Number(page.order) || 0,
      group: 'platform',
      url: /^https?:\/\//i.test(String(page.url || ''))
        ? String(page.url)
        : '/aurabot/api' + prefix + path,
    }
    pageDisposers.get(path)?.()
    pages.set(path, item)
    bumpNavigation()
    const removePage = () => {
      if (pages.get(path) === item) {
        pages.delete(path)
        pageDisposers.delete(path)
        remove(rec.offs, removePage)
        onRemove?.()
        bumpNavigation()
      }
    }
    pageDisposers.set(path, removePage)
    rec.offs.push(removePage)
    return removePage
  }

  function remove(list, item) {
    const i = list.indexOf(item)
    if (i >= 0) list.splice(i, 1)
  }

  function note(key, label, error) {
    const message = String(error && error.message ? error.message : error).slice(0, 500)
    const rec = live.get(key)
    if (rec) {
      rec.errors.unshift({ at: Date.now(), label, message })
      rec.errors.length = Math.min(rec.errors.length, 8)
    }
    log.warn(`模块「${key}」${label}出错：`, message)
  }

  function exportsOf(id) {
    const primary = live.get(id)
    if (primary) return primary.exports
    for (const rec of live.values()) if (rec.moduleId === id) return rec.exports
    return null
  }

  const pendingCleanups = new Set<Promise<void>>()
  function cleanup(fn) {
    const failed = (error) => log.warn('模块清理失败：', String(error?.message || error))
    try {
      const result = fn()
      if (result && typeof result.then === 'function') {
        const pending = Promise.resolve(result).then(() => {}, failed)
        pendingCleanups.add(pending)
        void pending.then(() => pendingCleanups.delete(pending))
      }
    } catch (error) {
      failed(error)
    }
  }

  function prepareDef(def) {
    return isSchema(def.config)
      ? {
          ...def,
          settings: schemaToSettings(def.config),
          defaults: schemaDefaults(def.config),
        }
      : def
  }

  async function start(def, source, extra: StartOptions = {}) {
    if (disposed || !isEnabled(def.id) || pausedAdapter(def)) return null
    const id = def.id
    const instance = String(extra.instance || '').trim()
    if (
      !instance &&
      def.kind === 'adapter' &&
      (modCfg(id).baseDisabled || modCfg(id).baseEnabled === false)
    )
      return null
    const key = instance ? instanceKey(id, instance) : id
    def = prepareDef(def)
    const rec: ModuleRecord = {
      key,
      moduleId: id,
      id,
      def,
      source,
      dir: source === 'builtin' ? def.packageDir || join(BUILTIN_DIR, id) : undefined,
      exports: null,
      lifetime: new AbortController(),
      offs: [],
      tools: [],
      contexts: [],
      rules: [],
      dshTools: [],
      errors: [],
      startedAt: Date.now(),
      ...extra,
      instance: instance || undefined,
    }
    definitions.set(id, def)
    fields.set(id, def.settings || [])

    if (source === 'user' && !instance && def.defaults && typeof def.defaults === 'object') {
      const cur = getConfig().ext?.[id] || {}
      const missing = Object.keys(def.defaults).filter((k) => !(k in cur))
      if (missing.length)
        setConfig({
          ...getConfig(),
          ext: {
            ...getConfig().ext,
            [id]: {
              ...Object.fromEntries(missing.map((k) => [k, def.defaults[k]])),
              ...cur,
            },
          },
        })
    }
    live.set(key, rec)
    if (source !== 'builtin' || errors.get(key)?.source !== 'user') errors.delete(key)
    generation++
    try {
      const api = makeApi(id, source, rec)
      const rawConfig = api.settings()
      for (const [name, meta] of dependencyEntries(def.inject)) {
        if (meta.required && !availableServices.has(name))
          throw new ServiceError(name, true, '缺少服务「' + name + '」')
      }

      const ctx = createPluginContext(api, {
        hostContext,
        dispatch: events.dispatch,
        bots: core.bots,
        bot: core.bot,
        Schema,
        h,
        pipeline: core.pipeline,
        commandTool: (session, name, args) =>
          runCommandTool(
            session,
            name,
            args,
            getConfig,
            buildTools,
            services.get('session-authority'),
          ),
        llm: core.llm,
        tts: core.tts,
        sessionFilter:
          source === 'user' && !builtinDefs.has(id) && def.filter !== false
            ? (session) => matchesPluginFilter(getConfig().pluginFilters?.[id], session)
            : undefined,
        startAdapter:
          core.adapters &&
          ((spec, config, signal) =>
            core.adapters.start(
              spec,
              config,
              signal,
              rec.key,
              def.kind === 'adapter' && modCfg(id).instanceBotIds?.includes(rec.key),
            )),
        services,
        registerPage: (page, onRemove) => registerPage(rec, page, onRemove),
        nativePreview:
          id === 'memory' && personaMemoryRuntime
            ? (read) => api.onDispose(personaMemoryRuntime.registerNativePreview(read))
            : undefined,
      })
      const config =
        def.kind !== 'adapter' && !instance
          ? new Proxy({} as Record<string, any>, {
              get(_target, prop) {
                return Reflect.get(ctx.config, prop)
              },
              has(_target, prop) {
                return Reflect.has(ctx.config, prop)
              },
              ownKeys() {
                return Reflect.ownKeys(ctx.config)
              },
              getOwnPropertyDescriptor(_target, prop) {
                const desc = Reflect.getOwnPropertyDescriptor(ctx.config, prop)
                return desc ? { ...desc, configurable: true } : undefined
              },
              set(_target, prop, value) {
                return Reflect.set(ctx.config, prop, value)
              },
              deleteProperty(_target, prop) {
                return Reflect.deleteProperty(ctx.config, prop)
              },
            })
          : rawConfig
      if (typeof def.apply !== 'function') throw new Error('模块没有 apply(ctx, config)')
      const r = def.apply(ctx, config)
      const exports = (r && typeof r.then === 'function' ? await r : r) ?? {}
      if (disposed || rec.stopped || live.get(key) !== rec) {
        cleanup(() => exports?.dispose?.())
        return null
      }
      rec.exports = exports
      validateTools(rec)
      log.info(
        `模块「${def.name || id}」${instance ? `实例 ${instance} ` : ''}${source !== 'user' ? '' : existsSync(join(rec.dir, '.aurabot-source.json')) ? '（模块市场）' : '（自己写的）'}已启动`,
      )
      bumpNavigation()
      emit('module/start', id, key)
      probes.initialize(key)
    } catch (error) {
      if (disposed || rec.stopped || live.get(key) !== rec) return null
      if (error instanceof RegistrationConflict) {
        rejectConflict(rec, error)
        return null
      }
      stop(key, { quiet: true })
      errors.set(key, {
        message: String(error && error.message ? error.message : error).slice(0, 800),
        at: Date.now(),
        source,
        invalidConfig: error instanceof PluginConfigError,
        adapter: def.kind === 'adapter',
        service: error instanceof ServiceError ? error : undefined,
      })
      bumpNavigation()
      log.warn(
        `模块「${def.name || id}」${instance ? `实例 ${instance} ` : ''}启动失败：`,
        error.message,
      )
    }
    return live.get(key)
  }

  function rejectConflict(rec: ModuleRecord, error: RegistrationConflict) {
    stop(rec.key, { quiet: true })
    errors.set(rec.key, {
      source: rec.source,
      at: Date.now(),
      message: error.message,
      conflictWith: error.owner,
    })
    const cfg = getConfig()
    if (rec.instance) {
      const own = cfg.ext[rec.id]
      const instances = (own.instances as any[]).map((item) =>
        (item.id ?? item.name) === rec.instance ? { ...item, enabled: false } : item,
      )
      setConfig({
        ...cfg,
        ext: { ...cfg.ext, [rec.id]: { ...own, instances } },
      })
    } else {
      setConfig({
        ...cfg,
        modules: {
          ...cfg.modules,
          [rec.id]: { ...cfg.modules[rec.id], enabled: false },
        },
      })
    }
    bumpNavigation()
    log.warn(error.message)
  }

  function stop(key, { quiet = false }: StopOptions = {}) {
    revisions.set(key, (revisions.get(key) || 0) + 1)
    const rec = live.get(key)
    if (!rec) return false
    live.delete(key)
    generation++
    bumpNavigation()
    rec.stopped = true
    rec.lifetime.abort()
    routes.removeOwner(key)
    clearTurnReminders(undefined, key)
    rec.cleaning = true
    try {
      for (const off of rec.offs.splice(0).reverse()) cleanup(off)
      cleanup(() => rec.exports?.dispose?.())
    } finally {
      rec.cleaning = false
    }
    rec.exports = null
    if (rec.dshTools.length) core.bridge?.refresh()
    if (!quiet) {
      log.info(
        `模块「${rec.def.name || rec.id}」${rec.instance ? `实例 ${rec.instance} ` : ''}已停下`,
      )
      emit('module/stop', rec.id, key)
    }
    return true
  }

  function stopModule(id, options: StopOptions = {}) {
    const keys = [
      id,
      ...[...live.keys()].filter((key) => key !== id && live.get(key)?.moduleId === id),
    ]
    let stopped = false
    for (const key of keys) if (stop(key, options)) stopped = true
    return stopped
  }

  async function startUser(u, instance = '') {
    if (disposed) return null
    const key = instance ? instanceKey(u.id, instance) : u.id
    const revision = revisions.get(key) || 0
    const stillWanted = () => {
      const users = isUserOn() ? scanUser() : []
      const base =
        wanted(u.id, users) === 'user' &&
        users.some((item) => item.id === u.id && item.file === u.file)
      if (!base || !instance) return base
      return instancesOf(u.id).some((item) => item.id === instance && item.enabled)
    }
    let def
    let stamp = ''
    try {
      const imported = await loadDefinition(importer, u)
      def = imported.def
      stamp = imported.stamp
      if (disposed || (revisions.get(key) || 0) !== revision) return null
      if (!stillWanted()) {
        resyncRequested = true
        return null
      }
    } catch (error) {
      if (disposed || (revisions.get(key) || 0) !== revision) return null
      if (!stillWanted()) {
        resyncRequested = true
        return null
      }
      errors.set(key, {
        message: String(error.message || error).slice(0, 800),
        at: Date.now(),
        source: 'user',
        fallback: builtinDefs.has(u.id),
      })
      bumpNavigation()
      log.warn(`模块「${key}」加载失败：`, error.message)
      userSeen.set(u.id, { ...u, stamp: importer.stamp(u) })
      return null
    }
    inspected.set(u.id, { def: prepareDef(def), file: u.file, stamp })
    userSeen.set(u.id, { ...u, stamp })

    const b = builtinDefs.get(u.id)
    const extra: Record<string, any> = { dir: u.dir }
    if (instance) extra.instance = instance
    if (b) {
      extra.replaces = b.version
      const m = modCfg(u.id)
      if (!m.forkedFrom)
        setConfig({
          ...getConfig(),
          modules: {
            ...getConfig().modules,
            [u.id]: { ...m, forkedFrom: b.version || version },
          },
        })
    }

    if (disposed || (revisions.get(key) || 0) !== revision) return null
    if (!stillWanted()) {
      resyncRequested = true
      return null
    }
    return start(def, 'user', extra)
  }

  function wanted(id, users) {
    if (!isEnabled(id)) return null
    const builtin = builtinDefs.get(id)
    const user = isUserOn() && users.find((u) => u.id === id)
    if (user && !(builtin && modCfg(id).useBuiltin)) {
      return pausedAdapter(user.manifest) ? null : 'user'
    }
    return builtin && !pausedAdapter(builtin) ? 'builtin' : null
  }

  function boot() {
    if (disposed) return Promise.resolve()
    const users = isUserOn() ? scanUser() : []

    const starting = []
    for (const def of builtins) {
      if (wanted(def.id, users) !== 'builtin') continue
      if (
        dependencyEntries(def.inject).some(
          ([name, meta]) => meta.required && !availableServices.has(name),
        )
      )
        continue
      starting.push(start(def, 'builtin'))
    }
    return (async () => {
      await Promise.all(starting)
      if (disposed) return
      globalThis.aurabot = {
        version,
        apiVersion: API_VERSION,
        modules: publicHandle,
        Schema,
        h,
      }
      installDocs()
      await sync()
      if (disposed) return
      startWatching()
    })().catch((error) => log.error('加载自己写的模块出错：', error.message))
  }

  function startWatching() {
    const kick = () => {
      if (disposed || pendingSync) return
      pendingSync = setTimeout(() => {
        pendingSync = null
        sync().catch((error) => log.warn('检查模块变化出错：', error.message))
      }, 150)
      pendingSync.unref?.()
    }
    let interval = 30_000
    for (const dir of roots) {
      try {
        mkdirSync(dir, { recursive: true })
        const watcher = watch(dir, { recursive: true, persistent: false }, (_event, file) => {
          if (
            file &&
            String(file)
              .split(/[\\/]/)
              .some(
                (part) =>
                  part === SNAP ||
                  part === '.git' ||
                  part === 'node_modules' ||
                  part.startsWith('.clone-'),
              )
          )
            return
          kick()
        })
        watchers.push(watcher)
        watcher.on?.('error', (error) => log.warn('模块目录监听出错：', error.message))
      } catch (error) {
        log.warn(`模块目录监听不支持递归（${error.message}），退回 3 秒轮询`)
        interval = 3000
      }
    }
    watching = setInterval(() => {
      sync().catch((error) => log.warn('检查模块变化出错：', error.message))
    }, interval)
    watching.unref?.()
    if (devDir) kick()
  }

  let syncing = null
  let resyncRequested = false
  let knownPackages = ''
  async function syncPass() {
    const discovered = scanUser()
    const idsOnDisk = new Set(discovered.map((source) => source.id))
    for (const id of inspected.keys()) if (!idsOnDisk.has(id)) inspected.delete(id)
    installed.clear()
    for (const source of discovered) installed.set(source.id, source)
    const inventory = JSON.stringify(discovered.map((source) => source.id).sort())
    if (inventory !== knownPackages) {
      knownPackages = inventory
      bumpNavigation()
    }
    const users = isUserOn() ? discovered : []
    const ids = new Set([
      ...builtinDefs.keys(),
      ...users.map((u) => u.id),
      ...[...live.values()].map((rec) => rec.moduleId),
    ])
    for (const id of ids) {
      if (disposed || resyncRequested) return
      const want = wanted(id, users)
      const rec = live.get(id)
      const u = users.find((x) => x.id === id)
      if (!want) {
        if (hasModule(id)) stopModule(id)
        userSeen.delete(id)
        const cached = inspected.get(id)
        if (cached && (!u || u.file !== cached.file || importer.stamp(u) !== cached.stamp))
          inspected.delete(id)
        for (const key of errors.keys())
          if ((key === id || key.startsWith(id + '@')) && !errors.get(key)?.conflictWith)
            errors.delete(key)
        if (u?.single && !inspected.has(id)) {
          try {
            const imported = await loadDefinition(importer, u)
            inspected.set(id, {
              def: prepareDef(imported.def),
              file: u.file,
              stamp: imported.stamp,
            })
          } catch (error) {
            errors.set(id, {
              message: String(error?.message || error).slice(0, 800),
              at: Date.now(),
              source: 'user',
              fallback: builtinDefs.has(id),
            })
          }
        }
        const def = installedDefinition(id, u)
        fields.set(id, (def.settings ?? []) as SettingsField[])
        continue
      }
      if (modCfg(id).baseDisabled || modCfg(id).baseEnabled === false) {
        let def = want === 'builtin' ? builtinDefs.get(id) : definitions.get(id)
        if (want === 'user' && u && (!def || userSeen.get(id)?.stamp !== importer.stamp(u))) {
          try {
            const imported = await loadDefinition(importer, u)
            def = prepareDef(imported.def)
            definitions.set(id, def)
            if (isSchema(def.config)) fields.set(id, schemaToSettings(def.config))
            else if (u.manifest) fields.set(id, u.manifest.settings)
            userSeen.set(id, { ...u, stamp: imported.stamp })
            clearInstanceSeen(id)
          } catch (error) {
            stopModule(id, { quiet: true })
            errors.set(id, {
              source: 'user',
              at: Date.now(),
              message: String(error.message || error),
            })
            continue
          }
        }
        if (def?.kind === 'adapter') {
          if (rec) stop(id, { quiet: true })
          errors.delete(id)
          await syncInstances(id, users)
          continue
        }
      }
      if (want === 'builtin') {
        if (rec && rec.source === 'builtin') {
          await syncInstances(id, users)
          continue
        }
        if (errors.get(id)?.source === 'builtin' && !rec && !dependencies.ready(id)) {
          if (errors.get(id)?.invalidConfig) await syncInstances(id, users)
          continue
        }
        if (hasModule(id)) stopModule(id)
        await start(builtinDefs.get(id), 'builtin')
        await syncInstances(id, users)
        continue
      }

      const seen = userSeen.get(id)
      const changed = !seen || seen.file !== u.file || seen.stamp !== importer.stamp(u)
      if (rec && rec.source === 'user' && !changed) {
        await syncInstances(id, users)
        continue
      }
      if (!changed && !dependencies.ready(id) && (!rec || rec.fallback)) {
        if (errors.get(id)?.invalidConfig) await syncInstances(id, users)
        continue
      }

      if (hasModule(id)) stopModule(id, { quiet: true })
      clearInstanceSeen(id)
      if (seen && changed && !devDir) log.info(`模块「${id}」文件改了，重新加载`)
      const revision = revisions.get(id) || 0
      const ok = await startUser(u)
      if (disposed) return
      const current = userSeen.get(id)
      if (devDir && current && current !== seen && (revisions.get(id) || 0) === revision) {
        // 手动同步和延迟到达的 watch 事件可能交错。只报告两个加载版本间确实变化的文件。
        const files = new Map<string, string>()
        importer.stamp(u, files)
        current.files = files
        if (seen && changed) {
          const paths = seen.files ? changedInputs(seen.files, files) : []
          if (!paths.length) paths.push(u.file)
          const root = u.developmentRoot || userDir()
          const line = reloadLine(
            `插件 ${id} 热重载${ok ? '完成' : '失败'}`,
            paths.map((file) => relative(root, file)).join(', '),
            { failed: !ok },
          )
          if (ok) console.log(line)
          else console.error(line)
        }
      }

      if (resyncRequested) continue
      if ((revisions.get(id) || 0) !== revision) {
        if (errors.get(id)?.invalidConfig) await syncInstances(id, users)
        continue
      }

      if (
        !ok &&
        builtinDefs.has(id) &&
        !errors.get(id)?.service &&
        !errors.get(id)?.invalidConfig
      ) {
        await start(builtinDefs.get(id), 'builtin')
        const back = live.get(id)
        if (back) {
          back.fallback = true
          log.warn(`模块「${id}」：你的版本没加载成功，先用内置的`)
        }
      }
      await syncInstances(id, users)
    }
    for (const id of [...userSeen.keys()])
      if (!users.some((u) => u.id === id)) {
        userSeen.delete(id)
        if (errors.get(id)?.source === 'user') errors.delete(id)
        bumpNavigation()
      }
  }

  function clearInstanceSeen(id) {
    for (const key of [...instanceSeen.keys()]) {
      if (key === id || key.startsWith(`${id}@`)) instanceSeen.delete(key)
    }
  }

  async function syncInstances(id, users) {
    const rec = live.get(id)
    const def = rec?.def || definitions.get(id) || builtinDefs.get(id)
    const u = users.find((x) => x.id === id)
    const source = rec?.source ?? wanted(id, users)
    const reusable =
      source === 'user' ? Boolean(def?.reusable ?? u?.manifest?.reusable) : Boolean(def?.reusable)
    const enabledInstances =
      reusable && isEnabled(id) && source ? instancesOf(id).filter((item) => item.enabled) : []
    for (const key of errors.keys()) {
      if (
        key.startsWith(id + '@') &&
        !instancesOf(id).some((item) => item.enabled && instanceKey(id, item.id) === key)
      ) {
        if (
          !errors.get(key)?.conflictWith ||
          !instancesOf(id).some((item) => instanceKey(id, item.id) === key)
        )
          errors.delete(key)
        instanceSeen.delete(key)
      }
    }

    for (const key of [...live.keys()]) {
      const running = live.get(key)
      if (!running || key === id || running.moduleId !== id) continue
      if (enabledInstances.some((item) => instanceKey(id, item.id) === key)) continue
      stop(key, { quiet: true })
      instanceSeen.delete(key)
      errors.delete(key)
      log.info(`模块「${id}」实例 ${running.instance} 已按配置移除`)
    }

    for (const item of enabledInstances) {
      if (disposed || resyncRequested) return
      const key = instanceKey(id, item.id)
      const snapshot = JSON.stringify(
        instanceSettings(getConfig().ext?.[id], fields.get(id) || def?.settings || [], item.id),
      )
      const running = live.get(key)
      if (running && running.source === source && instanceSeen.get(key) === snapshot) continue
      if (
        !running &&
        errors.get(key)?.service &&
        !dependencies.ready(key) &&
        instanceSeen.get(key) === snapshot
      )
        continue
      if (running) stop(key, { quiet: true })
      errors.delete(key)
      const started =
        source === 'builtin'
          ? await start(def, 'builtin', { instance: item.id })
          : await startUser(u, item.id)
      if (started || errors.get(key)?.service || errors.get(key)?.invalidConfig) {
        instanceSeen.set(key, snapshot)
      } else if (!errors.has(key)) {
        instanceSeen.delete(key)
      }
    }
  }

  function stopDisabled() {
    for (const [key, rec] of live) {
      if (
        !isEnabled(rec.moduleId) ||
        (!rec.instance &&
          rec.def.kind === 'adapter' &&
          (modCfg(rec.moduleId).baseDisabled || modCfg(rec.moduleId).baseEnabled === false)) ||
        (rec.source === 'user' && !isUserOn()) ||
        pausedAdapter(rec.def)
      ) {
        stop(key)
        userSeen.delete(rec.moduleId)
        instanceSeen.delete(key)
      }
    }
  }

  function sync() {
    if (disposed) return Promise.resolve()
    if (syncing) {
      resyncRequested = true
      return syncing
    }
    syncing = (async () => {
      do {
        resyncRequested = false
        await syncPass()
      } while (resyncRequested && !disposed)
    })().finally(() => {
      syncing = null
    })
    return syncing
  }

  async function reload(id) {
    if (id.includes('@')) {
      stop(id, { quiet: true })
      instanceSeen.delete(id)
      errors.delete(id)
      await sync()
      return status().find((m) => m.id === id.split('@')[0]) || null
    }
    stopModule(id, { quiet: true })
    clearInstanceSeen(id)
    errors.delete(id)
    userSeen.delete(id)
    await sync()
    return status().find((m) => m.id === id) || null
  }

  async function reloadOnConfigChange(
    beforeExt: Record<string, unknown> = {},
    nextExt: Record<string, unknown> = {},
    force: readonly string[] = [],
  ) {
    const ids = new Set([...force, ...Object.keys(beforeExt), ...Object.keys(nextExt)])
    for (const id of ids) {
      const changed = JSON.stringify((beforeExt || {})[id]) !== JSON.stringify((nextExt || {})[id])
      if (!changed && !force.includes(id)) continue

      const withoutInstances = (value) => {
        const { instances, ...base } = isObj(value) ? value : {}
        return base
      }
      if (
        !force.includes(id) &&
        (modCfg(id).baseDisabled ||
          modCfg(id).baseEnabled === false ||
          JSON.stringify(withoutInstances(beforeExt[id])) ===
            JSON.stringify(withoutInstances(nextExt[id])))
      ) {
        await sync()
        continue
      }
      const runningInstance = [...live.values()].some(
        (rec) => rec.moduleId === id && rec.key !== id,
      )
      if (runningInstance || instancesOf(id).length) {
        await reload(id).catch(() => {})
        continue
      }
      const previous = beforeExt[id]
      const next = nextExt[id]
      const registrationChanged =
        (isObj(previous) ? previous.registerCommands : undefined) !==
        (isObj(next) ? next.registerCommands : undefined)
      const running = live.get(id)?.def
      const def = running ?? definitions.get(id) ?? builtinDefs.get(id)
      if (
        !force.includes(id) &&
        !registrationChanged &&
        !errors.get(id)?.invalidConfig &&
        !errors.get(id)?.adapter &&
        running?.kind !== 'adapter' &&
        def?.reloadOnConfig !== true &&
        (!running || canRunWithSettings(running, isObj(next) ? next : {}))
      )
        continue
      await reload(id).catch(() => {})
    }
    probes.refresh()
  }

  function dispose() {
    if (disposed) return
    disposed = true
    for (const notify of healthListeners) notify()
    dependencies.off()
    events.close()
    clearInterval(watching)
    clearTimeout(pendingSync)
    for (const watcher of watchers) watcher.close()
    for (const id of [...live.keys()].reverse()) stop(id, { quiet: true })
    unbind?.()
    unlinkServices()
    cleanup(() => hostContext.stop())
    importer.dispose()
    routes.clear()

    if (globalThis.aurabot?.modules === publicHandle) delete globalThis.aurabot
  }

  async function shutdown() {
    dispose()

    try {
      await syncing
    } finally {
      while (pendingCleanups.size) await Promise.all(pendingCleanups)
    }
  }

  const builtinOff = () =>
    new Set([...builtinDefs.keys()].filter((id) => live.get(id)?.source !== 'builtin'))

  function capabilitiesOf(id) {
    const key = String(id || '')
    if (!ID_RE.test(key)) return []
    const builtin = builtinDefs.get(key)
    const bundled = builtin && (builtin.packageDir || join(BUILTIN_DIR, key))
    const running = live.get(key)
    const locations = running?.dir
      ? [running.dir]
      : modCfg(key).useBuiltin
        ? [bundled]
        : [idDir(key), bundled]
    for (const dir of locations) {
      if (!dir || !existsSync(dir)) continue
      const { manifest } = readManifest(dir, { id: key })
      if (manifest) return manifest.capabilities
    }
    return []
  }

  function inside(root, file) {
    const rel = relative(resolve(root), resolve(file))
    return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel)
  }

  function panelFile(id: string, rec = live.get(id), source = installed.get(id)) {
    if (modCfg(id).removed) return ''
    const builtin = builtinDefs.get(id)
    const fromUser = rec
      ? rec.source === 'user'
      : source && !(builtin && (modCfg(id).useBuiltin || !isUserOn()))
    if (fromUser && (!isUserOn() || source?.single)) return ''
    const def = rec?.def ?? installedDefinition(id, source)
    const root =
      rec?.dir ||
      (fromUser ? source?.dir : builtin?.packageDir || (builtin && join(BUILTIN_DIR, id)))
    if (typeof def.panel === 'function') return def.panel
    if (!root) return ''
    if (fromUser && source?.localDevelopment && isUserOn()) {
      const entry = panelEntry(root)
      if (entry) return entry
    }
    if (!def.panel) return ''
    try {
      const base = realpathSync(root)
      const file = realpathSync(
        resolve(base, typeof def.panel === 'string' ? def.panel : 'panel.js'),
      )
      return inside(base, file) && statSync(file).isFile() ? file : ''
    } catch {
      return ''
    }
  }
  function panelSource(id) {
    const file = panelFile(id)
    if (typeof file === 'function') return 'return (' + file.toString() + ')(React, h, ui, call)'
    if (file && file.endsWith('.ts') && installed.get(id)?.localDevelopment)
      return buildDevelopmentPanel(file, installed.get(id).dir)
    return file ? readFileSync(file, 'utf8') : null
  }

  async function removeModule(id, { purge = false }: RemoveModuleOptions = {}) {
    if (typeof id !== 'string' || !ID_RE.test(id)) return { ok: false, message: 'id 不对' }
    if (builtinDefs.get(id)?.kind === 'adapter')
      return {
        ok: false,
        message: '内置适配器随框架提供，请在机器人页面删除对应实例',
      }

    if (installed.get(id)?.localDevelopment)
      return { ok: false, message: '开发插件请在项目的 plugins 目录中管理源码。' }
    const singleName = existsSync(join(userDir(), `${id}.js`))
      ? `${id}.js`
      : existsSync(join(userDir(), `${id}.mjs`))
        ? `${id}.mjs`
        : ''
    if (singleName) {
      const singleFile = join(userDir(), singleName)
      const trashDir = join(userDir(), '.trash')
      mkdirSync(trashDir, { recursive: true })
      const folder = `${id}-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`
      stopModule(id)
      try {
        mkdirSync(join(trashDir, folder), { recursive: true })
        renameSync(singleFile, join(trashDir, folder, singleName))
        const scriptsMetaFile = join(userDir(), '.aurabot-scripts.json')
        if (existsSync(scriptsMetaFile)) {
          try {
            const meta = JSON.parse(readFileSync(scriptsMetaFile, 'utf8'))
            if (meta && typeof meta === 'object' && id in meta) {
              delete meta[id]
              writeFileSync(scriptsMetaFile, JSON.stringify(meta, null, 2) + '\n', 'utf8')
            }
          } catch {}
        }
        log.info(`已卸载单文件插件「${id}」，源码归档到 modules/.trash/${folder}`)
        if (purge) {
          rmSync(dataDir('modules-data', id), { recursive: true, force: true })
          const cfg = getConfig()
          const { [id]: _ext, ...ext } = cfg.ext || {}
          const { [id]: _mod, ...modules } = cfg.modules || {}
          setConfig({ ...cfg, ext, modules })
        }
      } finally {
        await sync()
      }
      const dataStatus = purge ? '数据和设置已清除' : '数据和设置已保留'
      return {
        ok: true,
        archive: `modules/.trash/${folder}`,
        message: `删掉了，源码已移到 modules/.trash/${folder}。${dataStatus}。`,
      }
    }
    const dir = idDir(id)
    if (!inside(userDir(), dir)) return { ok: false, message: 'id 不对' }
    if (!existsSync(dir)) return { ok: false, message: `modules/${id} 不存在` }
    if (!lstatSync(dir).isDirectory()) return { ok: false, message: `modules/${id} 不是文件夹` }
    const trash = join(userDir(), '.trash')
    mkdirSync(trash, { recursive: true })
    if (!lstatSync(trash).isDirectory())
      return { ok: false, message: 'modules/.trash 不是文件夹，没法归档' }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const folder = `${id.replaceAll('/', '__')}-${stamp}-${randomUUID().slice(0, 8)}`
    const archive = `modules/.trash/${folder}`
    stopModule(id)
    try {
      renameSync(dir, join(trash, folder))
      log.info(`已卸载插件「${id}」，源码归档到 ${archive}`)
      if (purge) {
        rmSync(dataDir('modules-data', id), { recursive: true, force: true })
        const cfg = getConfig()
        const { [id]: _ext, ...ext } = cfg.ext || {}
        const { [id]: _mod, ...modules } = cfg.modules || {}
        setConfig({ ...cfg, ext, modules })
      }
    } finally {
      await sync()
    }
    const dataStatus = purge ? '数据和设置已清除' : '数据和设置已保留'
    const fallback = builtinDefs.has(id) ? '内置版本会继续运行。' : ''
    return {
      ok: true,
      archive,
      message: `删掉了，源码和本地改动已移到 ${archive}。${dataStatus}。${fallback}`,
    }
  }

  let migrating = false
  async function switchDatabase(from: string, to: string) {
    if (migrating) throw Error('正在迁移数据库。')
    const active = () => services.provider('database-backend')
    if (active() !== from || !from || to === from) throw Error('当前数据库已经改变，请刷新。')
    migrating = true
    try {
      const source = isUserOn() && scanUser().find((entry) => entry.id === to)
      const def = source ? (await loadDefinition(importer, source)).def : builtinDefs.get(to)
      if (typeof def?.openDatabaseBackend !== 'function')
        throw Error('目标插件未安装或版本不支持迁移。')
      const dir = dataDir('modules-data', to)
      const backend = await def.openDatabaseBackend({
        dataDir: (...parts: string[]) => join(dir, ...parts),
      })
      const manager = exportsOf('database')
      if (active() !== from || !manager?.migrate) throw Error('数据库服务尚未就绪。')
      const select = (a: string, b: string) => {
        const cfg = getConfig()
        setConfig({
          ...cfg,
          modules: {
            ...cfg.modules,
            [a]: { ...cfg.modules?.[a], enabled: false },
            [b]: { ...cfg.modules?.[b], enabled: true },
          },
        })
      }
      const unlock = await manager.migrate(backend)
      try {
        select(from, to)
        await sync()
        if (active() !== to || !services.has('database')) throw Error('新数据库启动失败。')
      } catch (error) {
        unlock()
        select(to, from)
        await sync()
        throw error
      }
    } finally {
      migrating = false
    }
  }

  const builtinInventory = () =>
    [...builtinDefs.values()]
      .filter((def) => !coreModules.has(def.id))
      .map((def) => ({
        id: def.id,
        name: def.name || def.id,
        description: def.description || '',
        version: def.version || version,
        builtin: true,
        installed: !modCfg(def.id).removed,
        category: 'builtin',
        kind: def.kind || 'plugin',
      }))

  async function setBuiltinInstalled(id: string, installed: boolean, purge: boolean) {
    if (!installed && builtinDefs.get(id)?.kind === 'adapter')
      return {
        ok: false,
        message: '内置适配器随框架提供，请在机器人页面删除对应实例',
      }
    if (!builtinDefs.has(id) || coreModules.has(id))
      return { ok: false, message: '不能更改此内核功能' }
    if (scanUser().some((entry) => entry.id === id))
      return { ok: false, message: '请先卸载同名的外部插件' }
    if (Boolean(modCfg(id).removed) === !installed) return { ok: true, message: '安装状态已同步' }
    const cfg = getConfig()
    const item = !installed && purge ? {} : cfg.modules?.[id]
    const ext = { ...cfg.ext }
    if (!installed && purge) delete ext[id]
    if (!installed) stopModule(id)
    setConfig({
      ...cfg,
      ext,
      modules: {
        ...cfg.modules,
        [id]: { ...item, enabled: false, removed: !installed },
      },
    })
    bumpNavigation()
    await sync()
    if (!installed && purge) rmSync(dataDir('modules-data', id), { recursive: true, force: true })
    const message = (installed ? '已重新安装' : '已卸载') + '内置插件「' + id + '」'
    log.info(message)
    return { ok: true, message }
  }

  const { installDocs, promptFor } = createDocs({ userDir, version })

  const publicHandle = {
    use: exportsOf,
    has: hasModule,
    list: () => status().map(({ id, name, running }) => ({ id, name, running })),
    emit,
  }

  return {
    schemaOptions: (name: string, draft: Record<string, unknown>) =>
      hostContext.dynamicSchemas.options(name, draft),
    hasListeners: events.has,
    isBuiltinAdapter: (id: string) => builtinDefs.get(id)?.kind === 'adapter',
    failedAdapters: () =>
      [...errors]
        .filter(([key, error]) => error.adapter && isEnabled(key.split('@')[0]))
        .map(([instance, error]) => ({ instance, reason: error.message })),
    configForBot<T extends RawConfig = RawConfig>(pluginId: string, bot?: BotRef): T {
      const def = definitions.get(pluginId) ?? builtinDefs.get(pluginId)
      const resolvedFields = fields.get(pluginId) ?? def?.settings ?? []
      return configForBot<T>(getConfig(), pluginId, bot, {
        defaults: def?.defaults,
        fields: resolvedFields,
      })
    },
    isCoreModule: (id: string) => coreModules.has(id),
    disposeBotScopes,
    missingRequired(id: string, input?: RawConfig, instance?: string) {
      const def = definitions.get(id) ?? installedDefinition(id, installed.get(id))
      if (!def) return []
      return missingRequiredFields(def, isObj(input) ? input : {}, instance)
    },
    normalizeSettings(
      previous: Record<string, RawConfig>,
      next: Record<string, RawConfig>,
      patch: unknown,
      nextBotOverrides?: BotOverrideTable,
      botOverridePatch?: unknown,
    ) {
      if (isObj(patch)) {
        for (const id of Object.keys(patch)) {
          const def = definitions.get(id) ?? builtinDefs.get(id)
          if (def && isObj(next[id]))
            next[id] = normalizePluginEdit(def, previous[id] ?? {}, next[id])
        }
      }
      if (isObj(botOverridePatch) && isObj(nextBotOverrides)) {
        for (const id of Object.keys(botOverridePatch)) {
          const def = definitions.get(id) ?? builtinDefs.get(id)
          if (def && isObj(nextBotOverrides[id])) {
            nextBotOverrides[id] = normalizeBotOverrideEdit(
              def,
              next[id] ?? {},
              nextBotOverrides[id],
            )
          }
        }
      }
    },
    switchDatabase,
    toolCatalog: () => toolCatalog(core.bots?.list() || []),
    chatTools,
    toolCounts,
    registeredNames,
    builtinInventory,
    setBuiltinInstalled,
    testService: probes.test,
    adapterCatalog,
    fields,
    boot,
    sync,
    reload,
    dispose,
    shutdown,
    status,
    create: createPlugin,
    remove: removeModule,
    promptFor,
    panelSource,
    reloadOnConfigChange,

    stopDisabled,
    stop: (id, options) => stopModule(id, options),
    use: exportsOf,
    has: hasModule,
    running: (id) => live.get(id)?.source || null,
    generation: () => generation,
    services: {
      setOverride: (name: string, service: object | null) => services.setOverride(name, service),
      get: (name: string) => services.get(name),
      has: (name: string) => services.has(name),
      require: (name: string) => services.require(name),
      provide: (name: string, service: unknown) => services.provide(name, service, '@core'),
      names: () => services.names(),
    },
    pages: () =>
      [...pages.values()].sort((a, b) => a.order - b.order || a.path.localeCompare(b.path)),

    instances: (id) =>
      [...live.values()]
        .filter((rec) => rec.moduleId === id && rec.key !== id)
        .map((rec) => rec.instance),
    capabilitiesOf,

    healthUpdates,
    testEnabledServices,
    summarizeModules,
    navigationRevision: () => navigationRevisionCounter,
    emit,
    emitAsync,
    claim,
    filter,
    filterSync,
    buildTools,
    bail: (event: string, ...args: unknown[]) => events.dispatch('bail', undefined, event, args),

    listen: (event, fn) => events.subscribe('@core', event, fn),
    contextFor,
    clearTurnReminders,
    rules,
    commands,
    dshTools,
    builtinOff,
    handle: (path, req, res) => routes.handle(path, req, res),
    hasRoute: (path) => routes.has(path),
    routeAccess: (path, method?: string) => routes.access(path, method),
    dir: userDir,
  }
}
