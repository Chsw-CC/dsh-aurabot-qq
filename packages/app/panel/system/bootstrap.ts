import { sandboxAdapterId } from '../../../../src/core/bot/sandbox.ts'
import { panelSecret } from './secret-field.ts'
import { registeredThemes } from '../../../../src/core/config/plugin-themes.ts'
import { cpus, freemem, totalmem } from 'node:os'
import { DEFAULTS } from '../../../../src/core/config/shape/defaults.ts'
import { configRevision, publicConfig } from '../../../../src/core/config/index.ts'

const STAGE: Record<string, string> = { online: 'connected', connecting: 'connecting', registered: 'connecting', offline: 'disconnected', error: 'disconnected' }

export function connectionRows(enabled: boolean, rows: Array<{ instance: string; platform: string; id: string; selfId: string; status: string; nativeActions?: readonly string[]; appId?: string; nickname?: string; avatar?: string; reason?: string; configured?: boolean; adapterEnabled?: boolean }>) {
  return rows.map((row) => {
    const active = (enabled || row.instance === sandboxAdapterId) && row.adapterEnabled !== false
    return {
      ...(row.appId && { appId: row.appId }),
      ...(row.nickname && { nickname: row.nickname }),
      ...(row.avatar && { avatar: row.avatar }),
      nativeActions: row.nativeActions ?? [],
      platform: row.platform,
      instanceId: row.instance,
      ...(row.configured !== undefined && { configured: row.configured }),
      id: row.id,
      selfId: row.selfId,
      enabled: active,
      stage: active ? STAGE[row.status] || 'connecting' : 'disabled',
      status: row.status,
      reason: row.reason || '',
    }
  })
}

export function registerBootstrap({
  getConfig,
  connections,
  mods,
  coreIsReady,
  http,
  bootId,
  VERSION,
  areModulesReady,
  adapterRegistry,
}) {
  const { send, route, query } = http

  // ---------- 面板首屏：三条轻量只读接口（GET /panel/bootstrap|pulse|config，方案 §二/§2.1） ----------
  // 只读宿主内存：不探测网络、不启动连接、不重扫模块目录。
  // 鉴权/Host/CSRF 与其它管理面一致（route() 内统一过闸）；no-store 由 send() 统一带上。
  // 常用开关的界面显示值（调试模式口径与 publicConfig 相同：调试开着时调试模式显示为关）。
  const controlsView = () => ({
    enabled: Boolean(getConfig().enabled),
    debug: Boolean(getConfig().debug),
    safeMode: Boolean(getConfig().safeMode),
  })
  const connectionsView = () => connectionRows(Boolean(getConfig().enabled), connections())
  // 导航摘要：mods 尚未装配时给空表（bootstrap 用 modulesReady=false 提示面板先占位）。
  const navSummary = () => (mods ? mods.summarizeModules() : { navigationRevision: 0, modules: [] })
  const navRevision = () => (mods ? mods.navigationRevision() : 0)
  // 核心配置/路由未就绪：三条轻量 GET 统一回 503 BOOTSTRAPPING（方案 §2.1「启动与失败」）。
  const bootstrapping = (res) => {
    if (coreIsReady()) return false
    send(res, 503, { ok: false, code: 'BOOTSTRAPPING', bootId })
    return true
  }
  route('/panel/bootstrap', async (req, res) => {
    if (bootstrapping(res)) return
    const nav = navSummary()
    return {
      ok: true,
      bootId,
      configRevision: configRevision(),
      version: VERSION,
      controls: controlsView(),
      connections: connectionsView(),
      modulesReady: areModulesReady(),
      navigationRevision: nav.navigationRevision,
      modules: nav.modules,
      themes: registeredThemes(mods?.services),
      pages: mods ? mods.pages() : [],
    }
  })
  route('/panel/pulse', async (req, res) => {
    if (bootstrapping(res)) return
    return {
      ok: true,
      bootId,
      configRevision: configRevision(),
      navigationRevision: navRevision(),
      controls: controlsView(),
      connections: connectionsView(),
    }
  })
  let previous: { total: number; idle: number; at: number; cpu: number | null } | undefined
  route('/panel/machine', () => {
    const now = Date.now()
    if (!previous || now - previous.at >= 800) {
      const cores = cpus()
      const idle = cores.reduce((sum, core) => sum + core.times.idle, 0)
      const total = cores.reduce((sum, core) => sum + Object.values(core.times).reduce((a, b) => a + b, 0), 0)
      const cpu = previous && total > previous.total ? Math.round(100 * (1 - (idle - previous.idle) / (total - previous.total))) : null
      previous = { at: now, total, idle, cpu }
    }
    const total = totalmem()
    return { ok: true, machine: { cpu: previous.cpu, memory: total - freemem(), total, uptime: process.uptime() } }
  })
  route('/panel/bots', async () => {
    return { ok: true, bots: adapterRegistry.list() }
  })
  // 本机找到的浏览器：扫码登录 B 站 / 网易云时用，面板「浏览器」页展示
  route('/panel/browser', async req => {
    return { ok: true, ...(mods.use('browser')?.status(query(req).refresh === '1') ?? { found: false, candidates: [], message: '浏览器插件已停用' }) }
  })
  route('/panel/secret', async (req, res) => {
    if (req.method !== 'POST' || req.headers?.['x-aurabot-reveal'] !== '1') {
      return send(res, 403, { ok: false, message: '请从配置项查看密码' })
    }
    const ref = await http.readBody(req)
    return { ok: true, value: panelSecret(getConfig(), mods?.fields, ref) }
  })
  route('/panel/config', async (req, res) => {
    if (bootstrapping(res)) return
    // 面板草稿唯一的初始化/刷新来源：现有 publicConfig 的脱敏结果（密码/token 不回传原文）。
    return {
      ok: true,
      bootId,
      configRevision: configRevision(),
      defaults: DEFAULTS,
      config: publicConfig(getConfig(), mods?.fields),
    }
  })
}
