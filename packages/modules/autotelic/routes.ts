import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { verifyAuditChain, readAuditDay } from './impl/observe/audit.ts'
import { scheduleConfig, quietOf } from './impl/plan/schedule.ts'
import { verifyDecisionLog } from './impl/plan/index.ts'
import { envUsable } from './impl/exec/python.ts'
import { changeTakeover, takeoverView } from './impl/exec/takeover.ts'
import { reconcileDay, problemsText } from './impl/feedback/reconcile.ts'

export function registerRoutes(deps: Record<string, any>) {
  const { auditDir, audit, auditWired, note, log, own, settings, observe, constraintFile, ctxOf, getBook, journal, exec, schedule, oldSkills, resetEnvCache, probeFn, readEnv, pythonEnv, quietNow, liveModuleIds, takeoverProbe, takeoverBackup, ctx } = deps
  // ---------- 面板路由 ----------
  ctx.server.get('/autotelic/proposals', async () => {
    let list = []
    try { list = readdirSync(own('proposals')).filter((f) => f.endsWith('.md')).sort().reverse().slice(0, 20) } catch {}
    return { ok: true, list }
  })
  async function environment(req) {
    let probeOnly = false
    if (req && req.method === 'POST') {
      const body = await ctx.server.body(req).catch(() => ({}))
      if (body && typeof body.pythonBin === 'string' && body.pythonBin.trim()) {
        const bin = body.pythonBin.trim()
        const hit = await probeFn({ configured: bin })
        if (!hit || hit.bin !== bin) return { ok: false, message: `这个路径跑不出 Python 3（${bin}）。检查一下是不是全路径、是不是真装了` }
        ctx.updateConfig({ pythonBin: bin })
        resetEnvCache()
      }
      probeOnly = Boolean(body?.probe)
    }
    const s = settings()
    const env = s.enabled && s.allowPython ? await pythonEnv({ force: probeOnly }) : readEnv()
    return {
      ok: true,
      env: env || null,
      usable: envUsable(env),
      source: env?.source || '',
      hint: env?.pythonBin ? `${env.pythonBin}（${env.version}，${env.source === 'configured' ? '手填' : '自动探测'}，已持久化 env.json）` : '本机没有可用 Python（可以在这里手填解释器路径，会先验真再存）',
    }
  }
  ctx.server.get('/autotelic/env', environment)
  ctx.server.post('/autotelic/env', environment)
  async function run() {
    if (!settings().enabled) return { ok: false, message: '自主计划未启用' }
    const result = await schedule.fire('手动回味')
    return { ok: result.outcome === 'run', message: roundMessage(result), ...result }
  }
  ctx.server.post('/autotelic/plan', run)
  ctx.server.post('/autotelic/run', run)
  // v5 没有单步推进（行动单整单跑），旧按钮给一句实话。
  ctx.server.post('/autotelic/step', async () => ({ ok: false, message: 'v5 没有单步推进：行动单整单自动跑，用「现在想一轮」代替' }))
  // 零副作用预览（旧面板按钮兼容）：她最近的观察与想事过程，不写任何状态。
  ctx.server.get('/autotelic/preview', async () => {
    const c = ctxOf()
    const stats = observe.stats()
    const recent = observe.list({ limit: 8 }).map((r) => ({ id: r.id, at: r.ts, source: r.source, tag: r.tag, text: r.text }))
    return {
      ok: true,
      v5: true,
      observe: stats,
      recent,
      schedule: schedule.view(),
      feedback: c ? c.feedback.snapshot() : null,
      nextFireAt: schedule.view().nextFireAt,
      hint: 'v5 的决策是三段式回味：这里能看到她最近注意到什么、下一次回味排在什么时候',
    }
  })
  // touch-owner 确认闸：放行 / 待确认清单。
  ctx.server.post('/autotelic/confirm', async (req) => {
    if (!settings().enabled) return { ok: false, message: '自主计划没开' }
    const body = await ctx.server.body(req).catch(() => ({}))
    const c = ctxOf()
    if (body?.list) return { ok: true, pending: exec.pendingList() }
    const ticketId = String(body?.ticketId || '')
    if (!ticketId) return { ok: false, message: '缺 ticketId', pending: exec.pendingList() }
    // 取消：不执行任何一步，行动单作废（面板「取消」按钮）
    if (body?.action === 'cancel') {
      const rc = exec.cancel(ticketId)
      return { ok: rc.status === 'aborted', message: `行动单 ${ticketId}：${rc.status}${rc.why ? '（' + rc.why + '）' : ''}`, ...rc, pending: exec.pendingList() }
    }
    // 主人点了确认 = 真实投递 → 这时才开回应观察窗（集成审查中危 8：排队中不折靡冷度）
    const pendingItem = exec.pendingList().find((p) => p.ticketId === ticketId)
    const r = await exec.confirm(ticketId)
    if (pendingItem?.tag && r.status !== 'queued' && r.status !== 'aborted') {
      c.feedback.recordDelivery({ id: ticketId, tag: pendingItem.tag, text: pendingItem.intent })
    }
    return { ok: r.status === 'done' || r.status === 'failed', message: `行动单 ${ticketId}：${r.status}${r.why ? '（' + r.why + '）' : ''}`, ...r }
  })
  // 技能库面板口（GET 清单 + POST 回滚/归档——裁决一的安全兜底要能「按」不能只「看」，集成审查中危 5）。
  async function skills(req) {
    const c = settings().enabled ? ctxOf() : null
    if (req && req.method === 'POST' && c) {
      const body = await ctx.server.body(req).catch(() => ({}))
      if (body?.action === 'rollback' && body.stamp) {
        const r = c.skillsStore.rollback(String(body.stamp))
        note({ kind: 'autotelic/skill-rollback', args: { stamp: body.stamp, restored: r.restored || 0 }, outcome: r.ok ? '主人一键回滚技能库快照' : (r.why || '回滚失败') })
        return { ok: r.ok, message: r.ok ? `回滚了快照 ${body.stamp}（${r.restored} 个文件）` : (r.why || '回滚失败') }
      }
      if (body?.action === 'archive' && body.id) return { ok: true, ...c.skillsStore.archive(String(body.id)) }
      if (body?.action === 'revise' && body.id) return { ok: true, ...c.skillsStore.revise(String(body.id), { content: body.content, title: body.title }) }
      return { ok: false, message: '不认识的操作' }
    }
    return {
      ok: true,
      list: oldSkills.list(),
      v5: c ? { index: c.skillsStore.index(), stale: c.skillsStore.suggestStale(), snapshots: c.skillsStore.listSnapshots().slice(0, 20) } : null,
    }
  }
  ctx.server.get('/autotelic/skills', skills)
  ctx.server.post('/autotelic/skills', skills)
  // 反馈回路面板：快照 / 恢复 / 检视完成。
  async function feedbackState(req) {
    const c = ctxOf()
    if (req && req.method === 'POST') {
      const body = await ctx.server.body(req).catch(() => ({}))
      if (body?.action === 'resume' && body.tag) return { ok: true, ...c.feedback.resume(String(body.tag), ['mention', 'explicit', 'panel'].includes(body.source) ? body.source : 'panel'), snapshot: c.feedback.snapshot() }
      if (body?.action === 'clearReview') { c.feedback.clearReview(); return { ok: true, snapshot: c.feedback.snapshot() } }
      return { ok: false, message: '不认识的操作' }
    }
    return { ok: true, snapshot: c.feedback.snapshot() }
  }
  ctx.server.get('/autotelic/feedback', feedbackState)
  ctx.server.post('/autotelic/feedback', feedbackState)
  // 决策审计面板：「她最近想事的过程」（decisions.jsonl 尾部 + 链校验）。
  ctx.server.get('/autotelic/decisions', async () => {
    const file = own('decisions.jsonl')
    const chain = await verifyDecisionLog(file)
    let tail = []
    try {
      const lines = readFileSync(file, 'utf8').split('\n').filter((l) => l.trim())
      tail = lines.slice(-20).map((l) => { try { return JSON.parse(l) } catch { return { phase: 'corrupt' } } })
    } catch { /* 还没有决策日志 */ }
    return { ok: true, chain, tail: tail.reverse() }
  })
  // 接管 / 还原（保留）。
  ctx.server.post('/autotelic/takeover', async (req) => {
    const body = await ctx.server.body?.(req).catch(() => ({})) || {}
    const want = body.on === undefined ? !settings().takeover : Boolean(body.on)
    if (want === Boolean(settings().takeover)) return { ok: true, takeover: takeoverView(takeoverBackup()) }
    if (want) {
      const probe = takeoverProbe()
      if (!probe.length) {
        const live = liveModuleIds()
        return { ok: false, message: `没找到可接管的浏览模块${live.length ? `（在跑：${live.join('、')}）` : '（没有模块在跑？）'}。装了抖音/B站之类的模块再点`, takeover: takeoverView(takeoverBackup()) }
      }
      ctx.root.update(cfg => changeTakeover(cfg, probe))
      const backup = takeoverBackup()
      note({ kind: 'autotelic/takeover', args: { action: 'on', targets: Object.keys(backup) }, outcome: '主人手动点开接管' })
      log.info?.(`自驱：接管浏览模块 ${Object.keys(backup).join('、')}`)
      return { ok: true, message: `接管了 ${Object.keys(backup).join('、')}：自主循环已压制。刷什么由她的回味决定`, takeover: takeoverView(backup) }
    }
    const targets = Object.keys(takeoverBackup())
    ctx.root.update(cfg => changeTakeover(cfg, null))
    note({ kind: 'autotelic/takeover', args: { action: 'off', targets }, outcome: '主人手动关掉接管，原值已还原' })
    return { ok: true, message: targets.length ? `已还原 ${targets.join('、')} 的原配置` : '没接管过，不用还原', takeover: takeoverView({}) }
  })
  ctx.server.get('/autotelic/takeover-status', async () => ({
    ok: true,
    on: Boolean(settings().takeover),
    takeover: takeoverView(takeoverBackup()),
    candidates: takeoverProbe().map((t) => ({ id: t.id, key: t.key, from: t.from })),
    live: liveModuleIds(),
  }))
  // 调参（v5 收窄：只许动节奏键，其余主人面板改）。
  ctx.server.post('/autotelic/tune', async (req) => {
    const body = await ctx.server.body(req).catch(() => ({}))
    const patch = body && typeof body === 'object' ? body.patch || body : {}
    const ALLOWED = ['awakeFrom', 'awakeTo', 'minIntervalMinutes', 'maxIntervalMinutes', 'maxPerDay', 'igniteCooldownMinutes']
    const applied: Record<string, any> = {}
    const rejected: Record<string, any> = {}
    for (const [k, v] of Object.entries(patch || {})) {
      if (!ALLOWED.includes(k)) { rejected[k] = '不在可调清单'; continue }
      const n = Number(v)
      if (!Number.isFinite(n)) { rejected[k] = '要数字'; continue }
      applied[k] = n
    }
    if (Object.keys(applied).length) ctx.updateConfig(applied)
    note({ kind: 'autotelic/tune', args: { patch: applied, rejected: Object.keys(rejected) }, outcome: '调参动作本身进审计（C5）' })
    return { ok: true, message: `调好了：${Object.entries(applied).map(([k, v]) => `${k}=${v}`).join('、')}${Object.keys(rejected).length ? `（拒了 ${Object.keys(rejected).length} 项）` : ''}`, applied, rejected }
  })
  ctx.server.get('/autotelic/journal', async () => ({ ok: true, daily: journal.list('daily'), dreams: journal.list('dreams') }))
  ctx.server.get('/autotelic/day', async (req) => {
    const q = ctx.server.query(req)
    const date = String(q.date || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, message: '日期格式要 YYYY-MM-DD' }
    const audit = await readAuditDay(auditDir(), date)
    const dayTs = new Date(`${date}T00:00:00`).getTime()
    const dayEnd = dayTs + 24 * 3600_000
    const inDay = (ts) => ts >= dayTs && ts < dayEnd
    const taskId = String(q.taskId || '').trim()
    const book = getBook()
    if (taskId) {
      const task = book.list().find((t) => t.id === taskId)
      if (!task) return { ok: false, message: '账本里没有这条任务了（可能被修剪掉）' }
      const from = task.createdAt
      const to = task.status === 'active' ? Date.now() : (task.updatedAt || task.createdAt)
      const notes = []
      try {
        const nDir = own('notes')
        const all = readdirSync(nDir).filter((f) => f.endsWith('.md'))
        for (const f of all) {
          const full = join(nDir, f)
          const st = statSync(full)
          if (st.mtimeMs >= from && st.mtimeMs <= to + 60_000) notes.push({ file: f, at: st.mtimeMs, text: readFileSync(full, 'utf8').slice(0, 6000) })
        }
      } catch { /* notes 目录还没有 */ }
      notes.sort((a, b) => a.at - b.at)
      return { ok: true, date, taskId, task, notes, audit: audit.filter((a) => { const at = Date.parse(a.at || ''); return Number.isFinite(at) && at >= from && at <= to + 60_000 }) }
    }
    const tasks = book.list().filter((t) => inDay(t.createdAt) || inDay(t.updatedAt))
    const chain = await verifyAuditChain(auditDir())
    const reconciled = reconcileDay({ audit, tasks, dailyText: journal.read('daily', date), chain })
    return { ok: true, date, audit, tasks, daily: journal.read('daily', date), dream: journal.read('dreams', date), reconcile: { ok: reconciled.ok, problems: reconciled.problems, text: problemsText(reconciled.problems) } }
  })
  // 状态路由（v5：新状态 + 兼容旧面板字段 + takenOver 透明）。
  ctx.server.get('/autotelic/status', async () => {
    const cfg = settings()
    const chain = await verifyAuditChain(auditDir())
    const book = getBook()
    const tasks = book.list()
    const c = cfg.enabled ? ctxOf() : null
    const scfg = scheduleConfig(cfg)
    const quiet = quietOf(scfg)
    let decisions = null
    try { decisions = await verifyDecisionLog(own('decisions.jsonl')) } catch { decisions = null }
    return {
      ok: true,
      enabled: !!cfg.enabled,
      running: !!schedule.view().inFlight,
      quiet: { now: quietNow(), quietStart: quiet.quietStart, quietEnd: quiet.quietEnd, awakeFrom: cfg.awakeFrom, awakeTo: cfg.awakeTo },
      audit: { wired: auditWired(), dir: auditDir(), today: countToday(auditDir()), chain },
      summary: book.summary(),
      tasks: tasks.slice(-20).reverse(),
      heartbeats: book.meta().ticks,
      env: cfg.enabled && cfg.allowPython ? await pythonEnv() : readEnv(),
      skills: oldSkills.list().slice(0, 12),
      proposals: (() => { try { return readdirSync(own('proposals')).filter((f) => f.endsWith('.md')).length } catch { return 0 } })(),
      sayPending: (() => { try { return (JSON.parse(readFileSync(own('say-pending.json'), 'utf8') || '[]') || []).length } catch { return 0 } })(),
      takeover: takeoverView(takeoverBackup()),
      takenOver: takeoverBackup(),
      // —— v5 新状态 ——
      schedule: schedule.view(),
      observe: observe.stats(),
      feedback: c ? {
        suppress: Object.keys(c.feedback.snapshot().suppress),
        park: c.feedback.snapshot().park,
        breaker: c.feedback.snapshot().breaker,
        needsReview: c.feedback.needsReview(),
        silent: c.feedback.isSilent(),
      } : null,
      pendingConfirms: exec.pendingList(),
      decisions,
      constraintRuleChars: (() => { try { return readFileSync(constraintFile(), 'utf8').length } catch { return 0 } })(),
      screenVetoes: [],
    }
  })
  return { run, skills }
}

function roundMessage(r) {
  const o = r?.result?.outcome || r?.outcome
  if (o === 'tickets') {
    const done = (r?.result?.results || []).filter((x) => x.status === 'done').length
    const tks = r?.result?.tickets || []
    return `立项 ${tks.length} 个：${tks.map((t) => `「${t.intent}」`).join('、')}${done ? `，办完 ${done} 件` : ''}`
  }
  if (o === 'all-dead') return '这轮空手而归——没有想做的事（这是健康态）'
  if (o === 'silent') return '熔断静默期，这轮只积累不立项'
  if (o === 'skipped-unchanged') return '近期观察与上轮相同，本轮未调用模型'
  if (o === 'skipped-no-observation') return '最近没什么可回味的观察，这轮不立项'
  if (o === 'parse-fail') return '这轮没读出自己的念头（回包没解析出来），按全灭处理'
  if (o === 'skipped-busy') return '上一轮还没想完，先不叠'
  if (o === 'skipped-disabled') return '自主计划没开'
  if (o === 'skipped-quiet') return '现在是安静时段，想事了但不点火'
  if (o === 'skipped-ignite-cooldown') return '刚点燃过，歇一会儿再想'
  if (o === 'failed') return '这轮出错了，看日志'
  return `这轮结束：${o}`
}

/** 今天的审计条数（读文件数行，供面板显示；出错按 0 处理）。 */
function countToday(dir) {
  try {
    const d = new Date()
    const p = (n) => String(n).padStart(2, '0')
    const text = readFileSync(join(dir, `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.jsonl`), 'utf8')
    return text.split('\n').filter((l) => l.trim()).length
  } catch {
    return 0
  }
}
