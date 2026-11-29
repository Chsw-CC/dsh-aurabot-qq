import { proactiveAccountKey, proactiveDefaults } from '../../../../src/chat/proactive-settings.ts'
import { assertTarget, type Target } from '../../../../src/core/pipeline/target.ts'
import { loadConfig, mergeFromPanel } from '../../../../src/core/config/index.ts'
import { normalizeWorkspace } from '../../../../src/chat/reply/notices/relay.ts'

export function registerActivityRoutes({
  http,
  purposeOverview,
  petStatus,
  getModels,
  use,
  redactTokens,
  workspaceList,
  setConfig,
  getConfig,
  mods,
  log,
}) {
  const { route, readBody } = http

  // ---------- 面板代理：主动私聊 / 桌宠 ----------
  // 统一走 /panel/* 前缀，避免和模块自注册的 /purpose/*、/pet/* 路由撞名；模块缺新接口时降级返回 available:false。
  const selectedTarget = (target?: Target) => {
    if (target !== undefined) assertTarget(target)
    return target
  }
  route('/panel/purpose/status', async req => ({
    ok: true,
    purpose: purposeOverview(http.query(req).target ? selectedTarget(JSON.parse(http.query(req).target)) : undefined),
    pet: petStatus(),
    // 「素材打分模型」下拉的选项：DSH 里现有的全部模型（provider/model/name）。
    models: (getModels() || []).map((m) => ({
      provider: m.provider,
      model: m.model,
      name: m.name || m.model,
    })),
  }))
  route('/panel/purpose/preview', async req => {
    const pu = use('purpose')
    if (typeof pu?.preview !== 'function')
      return { ok: false, available: false, message: '主动私聊模块没在跑，没法预览' }
    const result = await pu.preview(selectedTarget((await readBody(req)).target))
    return result ? { ok: true, result: redactTokens(result) } : { ok: false, message: '请选择一个在线的主人私聊', targets: pu.targets() }
  })
  route('/panel/purpose/run', async req => {
    const pu = use('purpose')
    if (typeof pu?.run !== 'function') return { ok: false, available: false, message: '主动私聊模块没在跑' }
    const { target } = await readBody(req)
    if (!target?.selfId) return { ok: false, message: '请选择在线机器人和主人' }
    const r = await pu.run('面板', selectedTarget(target))
    const msg =
      r &&
      {
        sent: '已经去找你了',
        silent: '她这轮想了想，决定不说（不硬发）',
        muted: '主人在私聊里让她闭嘴了',
        'select-owner': '请选择要联系的主人账号',
        'no-owner': '没有在线的主人私聊连接',
        'delivery-failed': '未确认消息送达',
        unavailable: '账号已离线或配置已变更',
        disabled: '主动私聊开关是关的',
      }[r.outcome]
    return {
      ok: !!r && !['disabled', 'select-owner', 'no-owner', 'unavailable', 'delivery-failed', 'failed'].includes(r.outcome),
      targets: pu.targets(),
      message: msg || (r ? `这轮结束：${r.outcome}` : '没有结果'),
      result: redactTokens(r),
    }
  })
  // 上报开关：按工作区分别控制「审批」「提问」要不要发到 QQ
  route('/notice/state', async () => {
    const c = loadConfig()
    const n: Record<string, any> = c.notice || {}
    const workspaces = workspaceList().map((w) => {
      const path = String(w?.path || '')
      const key = normalizeWorkspace(path)
      const o = n.workspaces?.[key] || {}
      return {
        path,
        name: String(w?.name || path.split(/[\\/]/).filter(Boolean).pop() || path),
        sessions: Array.isArray(w?.sessionIds) ? w.sessionIds.length : 0,
        approval: typeof o.approval === 'boolean' ? o.approval : n.approval !== false,
        question: typeof o.question === 'boolean' ? o.question : n.question !== false,
      }
    })
    return {
      ok: true,
      enabled: n.enabled !== false,
      approval: n.approval !== false,
      question: n.question !== false,
      workspaces,
    }
  })
  route('/notice/toggle', async (req) => {
    const b = await readBody(req)
    const kind = b.kind === 'question' ? 'question' : 'approval'
    const value = b.value !== false
    const c = loadConfig()
    const notice = { ...(c.notice || {}) }
    notice.workspaces = { ...(notice.workspaces || {}) }
    const ws = String(b.workspace || '').trim()
    if (ws) {
      // 只接受绝对路径：相对路径（../x、foo/bar）写进配置只会变成永远对不上的键
      if (!/^([a-zA-Z]:[\\/]|\/)/.test(ws)) return { ok: false, message: 'workspace 必须是绝对路径' }
      const key = normalizeWorkspace(ws)
      notice.workspaces[key] = { ...(notice.workspaces[key] || {}), [kind]: value }
    } else {
      notice[kind] = value
    }
    // 带上整份配置：保存时只和默认值合并，只传 notice 会把其他设置全重置
    setConfig({ ...getConfig(), notice })
    return { ok: true, notice }
  })
  route('/panel/purpose/config', async req => {
    const { target, ...patch } = await readBody(req)
    const service = use('purpose')
    const current = target?.selfId && service?.settings?.(selectedTarget(target))
    if (!current || !service.targets().some(t => t.platform === target.platform && t.botId === target.botId && t.id === target.id)) {
      return { ok: false, message: '请选择当前在线的机器人和主人' }
    }
    const entries = Object.entries(patch)
    if (!entries.length || entries.some(([key, value]) => !Object.hasOwn(proactiveDefaults, key) ||
        (key === 'allow' ? !Array.isArray(value) || value.some(id => typeof id !== 'string') : typeof value !== typeof proactiveDefaults[key]))) {
      return { ok: false, message: '主动私聊配置项无效' }
    }
    const key = proactiveAccountKey(target)
    const cfg = getConfig()
    setConfig(mergeFromPanel(cfg, { speakUp: { accounts: { [key]: { ...current, ...patch } } } }, mods?.fields))
    return { ok: true, purpose: purposeOverview(target) }
  })
  route('/panel/pet/status', async () => ({ ok: true, pet: petStatus() }))
}
