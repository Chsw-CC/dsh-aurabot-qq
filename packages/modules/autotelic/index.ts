import { createHash } from 'node:crypto'
import { careSuggestion } from './impl/plan/upcoming.ts'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readFile as readFileP, writeFile as writeFileP } from 'node:fs/promises'
import { join } from 'node:path'
export { createAuditor } from './impl/observe/audit.ts'
import { createObserve, createChatCollector, createEmotionBridge } from './impl/observe/index.ts'
import { resolveTags } from './impl/feedback/tags.ts'
import { createSchedule, scheduleConfig, quietOf } from './impl/plan/schedule.ts'
import { createPlanner, reviewRound, verifyDecisionLog } from './impl/plan/index.ts'
import { createConstraintWatcher, check as constraintCheck, rulesText as rulesTextOf } from './impl/exec/constraint.ts'
import { createExecV5 } from './impl/exec/index.ts'
import { createFeedback } from './impl/feedback/index.ts'
import { createSkillStore, createSkills, writeUserModule } from './impl/feedback/skills.ts'
import { createPrefixCache } from './impl/feedback/prefix.ts'
import { createBook } from './impl/plan/book.ts'
import { probePython, loadEnvCache, saveEnvCache, envUsable, runPython } from './impl/exec/python.ts'
import { probeTakeovers, findFlipped, repressTakeover, takeoverView } from './impl/exec/takeover.ts'
import { createJournal } from './impl/observe/reflect.ts'
import { inQuietHours } from '../../../src/core/support/time/clock.ts'
import { dataDir, writeJson } from '../../../src/core/store/index.ts'
import { isOwnerRoom } from '../../../src/core/config/owners.ts'
import { personaDataDir, personaNow, currentPersonaText } from '../../../src/persona/personas.ts'

type PythonEnvOptions = Partial<Record<'force', any>>

export const name = '自主计划'

export const version = '0.5.0'

export const platforms = ['*']

export const description = '根据近期观察提出计划、筛选行动并复盘。默认开启。每分钟检查排程，到期且有新观察才调用模型；也可以手动运行。'

export const tab = 'autotelic'

export { config } from './config.ts'

import { registerRoutes } from './routes.ts'
export function apply(ctx, config) {
  ctx.provide('upcoming-care', { suggest: careSuggestion })
  const auditDir = () => ctx.dataDir('audit')
  const audit = () => ctx.get('autotelic-audit')
  const auditWired = () => Boolean(audit())
  const note = (entry) => audit()?.note?.(entry)
  const log = ctx.logger

  const own = (...parts) => {
    const dir = personaDataDir(ctx.root.config, personaNow(ctx.root.config))
    return dir === dataDir() ? ctx.dataDir(...parts) : join(dir, 'autotelic', ...parts)
  }
  const hub = ctx.chat
  const settings = () => ({ ...ctx.config, enabled: true })

  // ---------- 感知层（无 IO 副作用，可安全在 setup 构造） ----------
  const tagsOf = () => { try { return resolveTags((...p) => ctx.dataDir(...p)) } catch { return undefined } }
  const observe = createObserve({
    file: () => own('observations.jsonl'),
    tagsOf,
    hooks: {
      onCorrection: (c) => { try { ctxOf()?.feedback.ingestCorrection(c.text, { tags: [c.tag] }) } catch (e) { log.debug?.('自驱v5：纠偏入表失败：', e?.message) } },
    },
  })
  const chatCollector = createChatCollector({ hub, identity: { owner: () => ctx.chat.owner() }, observe })

  let lastEmoAt = 0
  let lastEmoKey = ''
  const emotionBridge = createEmotionBridge({
    observe,
    fetchEmotions: () => {
      let s: any = null
      try { s = ctx.get('mood')?.state?.() } catch { s = null }
      if (!s || !Number(s.emotionsAt) || Number(s.emotionsAt) <= lastEmoAt) return []
      lastEmoAt = Number(s.emotionsAt)
      const top = s.emotionTop?.[0]?.key
        || (s.emotions && Object.entries(s.emotions as Record<string, number>).sort((a, b) => (b[1] || 0) - (a[1] || 0))[0]?.[0])
        || ''
      if (!top || top === lastEmoKey) return []
      lastEmoKey = top
      return [{ text: `这阵子心里主要的感觉是「${top}」`, tag: '牵挂', salience: 0.6, ts: Number(s.emotionsAt) }]
    },
  })

  // ---------- 决策环 / 排程 / 执行（纯闭口，setup 期零 IO） ----------
  const constraintFile = () => own('constraints.txt')
  const prefixCache = createPrefixCache()

  let engine = null // 重件（有 IO 面）懒初始化：enabled=false 时绝不构造（场景 1 零 IO）
  function ctxOf() {
    if (engine) return engine
    const feedback = createFeedback({
      file: own('feedback.json'),
      // 中危 9（集成审查）：feedback 的事件流水另立文件，不再 append 进 decisions.jsonl——
      // 那条链由 plan.js 的哈希链独占，旁路写入会被 verifyDecisionLog 判成断链。
      decisionsFile: own('feedback-events.jsonl'),
      settings,
      log,
    })
    const watcher = createConstraintWatcher({ file: constraintFile(), onAudit: note })
    const skillsStore = createSkillStore(ctx.dataDir('skills'), {
      distill: (entries) => distillViaLlm(entries),
      personaFile: personaCardPath(),
      log: (...v) => log.warn?.(...v),
    })
    // 决策环（decisions.jsonl 路径在初始化时定死；人格切换后由下一次 init 生效）
    const planner = createPlanner({ decisionFile: own('decisions.jsonl'), hub, settings, log })
    // 执行器（book/skills/feedback 全部接已解析实例；touch-owner 确认队列在本实例内）
    const exec = createExecV5({
      settings,
      hub,
      book: {
        addTask: (...a) => getBook().addTask(...a),
        close: (...a) => getBook().close(...a),
      },
      skills: skillsStore,
      feedback,
      auditNote: note,
      dataDir: own(''),
      hooks: { selfCheck: selfCheckOwner },
      log,
    })
    engine = { feedback, watcher, skillsStore, planner, exec }
    return engine
  }
  function personaCardPath() {
    try {
      const id = personaNow(ctx.root.config)
      return personaDataDir(ctx.root.config, id, `${id}.md`)
    } catch { return '' }
  }
  /** 技能提炼调用（晋升注入点）：一次 LLM 调用把同主题记忆合成方法论；失败由 skills.js 模板兜底。 */
  async function distillViaLlm(entries) {
    if (!hub?.runSystemTurn) return null
    const raw = await hub.runSystemTurn('autotelic-distill', '自驱 · 技能提炼',
      [
        '把下面这几条同主题的经历片段，提炼成一条她自己的做事方法论。',
        '只输出 JSON 数组：[{"title":"方法名（≤20字）","content":"分步怎么做（≤300字）"}]',
        JSON.stringify(entries),
      ].join('\n'),
      { timeoutMs: 60000, noTools: true, key: 'distill' })
    const m = String(raw ?? '').match(/\[[\s\S]*\]/)
    return m ? JSON.parse(m[0]) : null
  }

  /** touch-owner 发言自查（§3.5）：「这条消息删掉主人会损失什么」，答不出就不放行。 */
  async function selfCheckOwner({ ticket, step, text }) {
    if (!hub?.runSystemTurn) return { pass: false, loss: '' }
    const raw = await hub.runSystemTurn('autotelic-selfcheck', '自驱 · 发言自查',
      [
        '你想对主人说下面这句话。回答一个问题：删掉这条消息，主人会损失什么？',
        '答不出具体损失就输出 {"loss":""}（那就不该发）；答得出输出 {"loss":"一句话"}。只输出 JSON。',
        `场景：${ticket?.intent || ''}；内容：${String(text || '').slice(0, 400)}`,
      ].join('\n'),
      { timeoutMs: 60000, noTools: true, key: 'selfcheck' })
    const m = String(raw ?? '').match(/\{[\s\S]*\}/)
    const loss = m ? String(JSON.parse(m[0]).loss || '') : ''
    return { pass: loss.length > 0, loss }
  }

  // 账本按人格惰性切换（文件跟着 own() 走，人格一换就换一本，切回来接着记）。
  let bookInst = null
  let bookKey = ''
  function getBook() {
    const dir = own('')
    if (!bookInst || bookKey !== dir) {
      bookInst = createBook({
        file: join(dir, 'ledger.json'),
        maxActive: Number(settings().maxTasksActive) || 8,
        maxSteps: Number(settings().maxSteps) || 8,
        actionsPerHour: Number(settings().budgetActionsPerHour) || 12,
        log,
      })
      bookKey = dir
    }
    return bookInst
  }

  const journal = createJournal(() => own())

  // ---------- 心念点火事件（沉淀完成 → 下一拍点燃一次回味） ----------
  let igniteQueuedAt = 0
  function queueIgnite() { igniteQueuedAt = Date.now() }

  // ---------- 复盘接线：exec 终态 → plan.reviewRound → skills.ingestReflection ----------
  function makeReviewer() {
    const c = ctxOf()
    return async (review) => {
      const artifact = await reviewRound(review, { decisionFile: own('decisions.jsonl'), hub, settings, log })
      const ing = await c.skillsStore.ingestReflection(artifact)
      if (ing.ok) {
        note({ kind: 'autotelic/reflect', args: { ticket: review.ticketId, next: artifact.suggestions?.next }, outcome: `沉淀：${ing.id}` })
        if ((ing.promoted || []).length) queueIgnite() // 晋升发生 → 下一拍点燃一次回味（心念点火）
      }
      return artifact
    }
  }

  const exec = { // 路由面用的稳定句柄：真身懒构造在 ctx.exec（确认队列同实例，跨路由一致）
    run: (ticket, opts) => ctxOf().exec.run(ticket, opts),
    confirm: (id) => ctxOf().exec.confirm(id),
    cancel: (id) => ctxOf().exec.cancel(id),
    pendingList: () => (engine ? engine.exec.pendingList() : []),
  }

  // ---------- 一轮回味（schedule.run 回调）：观察窗口 → 生成 → 把关 → 前置否决 → 行动 ----------
  async function runRound(reason, meta: {scheduled?: boolean} = {}) {
    const c = ctxOf()
    const s = settings()
    // 1) 约束同步（面板文本框 → constraints.txt）+ 变更感知（「主人改了规矩」可感知）
    await syncConstraints()
    const chg = await c.watcher.detectChange().catch(() => ({ changed: false }))
    if (chg.changed && chg.event) {
      observe.append({ source: 'note', tag: '牵挂', text: `主人改了规矩：${(chg.event.added || []).length} 增 ${(chg.event.removed || []).length} 删`, salience: 1 })
      queueIgnite()
    }
    const rules = (await c.watcher.load()).rules
    const constraintRulesText = rulesTextOf(rules)

    // 2) 静默轮（熔断期）：只积累不立项（§3.6）
    if (c.feedback.isSilent()) return { outcome: 'silent', why: '熔断静默期' }

    // 3) 观察窗口（近端 3 天原文；ts → plan 契约的 at；抑制/park 中 tag 的观察不进窗口）
    const since = Date.now() - 3 * 24 * 3600_000
    const kept = observe.list({ since, limit: 100000 })
      .filter((r) => c.feedback.weightOf(r.tag) > 0)
    const window = [
      ...kept.filter((r) => r.source === 'chat').slice(-40),
      ...kept.filter((r) => r.source !== 'chat').slice(-40),
    ]
      .sort((a, b) => a.ts - b.ts)
      .map((r) => ({ id: r.id, at: r.ts, source: r.source, tag: r.tag, text: r.text }))
    if (window.length < 2) return { outcome: 'skipped-no-observation' }

    const signature = createHash('sha256').update(JSON.stringify(window.map(row => row.id))).digest('hex')
    const cursor = own('last-planned-observations.json')
    if (meta.scheduled && readJsonSafe(cursor, null)?.signature === signature) {
      return { outcome: 'skipped-unchanged' }
    }

    // 4) 人格锚 + 本能附加段 + 技能索引 + 自身状态薄摘要（§9.3：前缀段稳定可缓存）
    let personaSummary = ''
    try { personaSummary = String(currentPersonaText(personaNow(ctx.root.config)) || '').slice(0, 1200) } catch { personaSummary = '' }
    const instincts = c.skillsStore.list('instinct').map((d) => ({ id: d.id, title: d.meta.title, content: String(d.body || '').slice(0, 300) }))
    const instinctExtra = instincts.map((d) => `【本能·${d.title}】${d.content}`).join('\n')
    const prefixText = prefixCache.build({ personaSummary, instincts, constraints: constraintRulesText })
    const skillIndex = (c.skillsStore.index().items || [])
      .filter((i) => i.layer === 'skills' || i.layer === 'instinct')
      .map((i) => `${i.id} | ${i.title || ''} | ${(i.tags || []).join('/')}`)
      .join('\n')
    const selfState = `近期行动：${getBook().list().slice(-3).map((t) => `${t.title}:${t.status}`).join('；') || '（无）'}；观察总量 ${observe.stats().total}`

    // 5) 三段决策环（①生成 → ②把关；constraintRules 已在前缀段与把关前置否决注入）
    const round = Math.floor(Date.now() / 60000)
    const res = await c.planner.decideRound({
      round,
      persona: { summary: personaSummary, instinctExtra },
      constraintRulesText,
      observations: window,
      selfState,
      skillIndex,
      ticketBudget: { maxSteps: 4, timeoutMs: Number(s.scriptTimeoutMs) || 120000 },
      // D15：前缀段走 prefix.js 的缓存拼装（同一输入永远同一输出，version hash 没变就不重拼）
      systemPrefix: prefixText,
    })
    writeJson(cursor, { signature })
    const dead = res.outcome !== 'tickets'
    const breaker = c.feedback.recordRound({ dead })
    if (dead) return { outcome: res.outcome, deadReasons: res.deadReasons, dropped: res.dropped, breaker }

    // 5.5) park 挂起项：进下轮观察（挂起的念头不蒸发）+ 90 天复活检查（集成审查中危 6）
    for (const p of res.parked || []) recordParked(p)

    // 6) 集成层前置否决（constraint.check 机械核对，排最前，§3.3 判据 0）+ 反馈权重过滤 → 执行
    const reviewer = makeReviewer()
    const results = []
    for (const tk of res.tickets) {
      const veto = constraintCheck(rules, tk)
      if (veto.vetoed) {
        note({ kind: 'autotelic/constraint-veto', args: { ticket: tk.id, tag: tk.tag, rules: veto.hits.map((h) => h.index) }, outcome: 'constraintRules 前置否决：在念头阶段就停下' })
        c.feedback.recordStop()
        results.push({ ticket: tk.id, status: 'rejected', why: '触犯强制约束规则' })
        continue
      }
      if (c.feedback.weightOf(tk.tag) <= 0) {
        results.push({ ticket: tk.id, status: 'skipped', why: '该方向被抑制/park 中' })
        continue
      }
      // §3.7 注入位置二：约束全文进行动单，exec 会在每个执行回合头部前置
      tk.constraintRulesText = constraintRulesText
      // 必修①（D9 链路）：立项时把「她会不会这件事」锚到既有技能——resolveMethod 命中
      // 就写 skillId（exec 终态落账时会调 skills.recordOutcome(skillId, …)）；
      // 未命中（探索模式）不硬凑，行动结束后按对象形态 { tag, status } 记账（skills 已支持）。
      const method = c.skillsStore.resolveMethod(tk.tag, { kind: tk.tag, text: `${tk.intent} ${tk.reason}` })
      if (method?.doc?.meta?.id) tk.skillId = method.doc.meta.id
      // recordDelivery 挪到真实投递之后（集成审查中危 8 后半）：确认排队中不开观察窗，
      // 免得没发出去的行动到点被记 ignored 折磨冷度。
      const outcome = await exec.run(tk, { plan: { reviewRound: reviewer } })
      if (tk.ownerSide && outcome.status !== 'queued') c.feedback.recordDelivery({ id: tk.id, tag: tk.tag, text: tk.intent })
      // 未锚到技能的行动单：熟练度链路也要全通——按对象形态记账（aborted 内部不计分）；
      // 库里还没有该方向条目时（探索模式），把真实终态立为候选记忆（下一轮就能被 resolveMethod 命中）
      if (!tk.skillId && (outcome.status === 'done' || outcome.status === 'failed')) {
        try {
          const rec = await c.skillsStore.recordOutcome({ tag: tk.tag, status: outcome.status, ownerResponse: outcome.ownerResponse || '' })
          if (!rec.ok && String(rec.why || '').includes('落不到任何条目')) {
            await c.skillsStore.ingestReflection({ topic: tk.tag, text: `行动「${tk.intent}」真实复用终态 ${outcome.status}（立为候选经验）`, finalStatus: outcome.status })
          }
        } catch (e) { log.debug?.('自驱v5：终态记账失败：', e?.message) }
      }
      results.push({ ticket: tk.id, status: outcome.status, why: outcome.why || '' })
      if (outcome.status === 'aborted' || outcome.status === 'rejected') c.feedback.recordStop()
    }
    return { outcome: 'tickets', tickets: res.tickets.map((t) => ({ id: t.id, intent: t.intent, tag: t.tag })), results, breaker }
  }

  // ---------- park 挂起表：挂起的念头进下轮观察 + 90 天复活检查（集成审查中危 6） ----------
  function recordParked(p) {
    const file = own('parked.json')
    const list = readJsonSafe(file, [])
    const at = Date.now()
    const entry = { title: String(p.title || '').slice(0, 120), tag: String(p.tag || ''), evidence: Array.isArray(p.evidence) ? p.evidence : [], gateWhy: String(p.gateWhy || '').slice(0, 160), parkedAt: at }
    // 复活检查：挂满 90 天的念头——摘掉，写一条高显著度观察让下一轮重新惦记它
    const revive = []
    const keep = []
    for (const e of [...list, entry]) {
      if (at - (e.parkedAt || 0) >= 90 * 24 * 3600_000) revive.push(e)
      else keep.push(e)
    }
    writeJsonSafe(file, keep.slice(-50))
    const tagOf = (t) => (isValidParkTag(t) ? t : '未完成')
    for (const e of revive) {
      observe.append({ source: 'note', tag: tagOf(e.tag), text: `这个念头挂了 90 天，重新想想：${e.title}`, salience: 0.9 })
    }
    observe.append({ source: 'note', tag: tagOf(entry.tag), text: `有个念头被自己挂起了（等换个时机或主人松口）：${entry.title}`, salience: 0.8 })
  }
  function isValidParkTag(tag) { try { return resolveTags((...p) => ctx.dataDir(...p)).includes(tag) } catch { return false } }

  /** 面板 constraintRules 文本框 → constraints.txt 落盘（watcher 的真相来源）。 */
  async function syncConstraints() {
    const text = String(settings().constraintRules ?? '')
    try {
      const cur = await readFileP(constraintFile(), 'utf8').catch(() => null)
      if (cur !== text) {
        await writeFileP(constraintFile(), text, 'utf8')
        note({ kind: 'autotelic/constraint-sync', args: { chars: text.length }, outcome: '面板约束已同步落盘' })
      }
    } catch (e) { log.debug?.('自驱v5：约束同步失败：', e?.message) }
  }

  // ---------- 排程（双轨：定时回味 + 心念点火） ----------
  const schedule = createSchedule({ settings, file: () => own('schedule.json'), run: runRound, hooks: { onError: (e) => log.debug?.('自驱v5：回味出错：', e?.message) } })

  // ---------- 主人回应记账（通道层规则，不耗模型调用，§3.6） ----------
  /** 从一段文本里抽 ≥2 字关键词段（判「主人的话是否在回应这次行动」用）。 */
  const keywordsOf = (text) => String(text || '')
    .split(/[，。！？、；：,.!?;:\s（）()"「」''—…]+/)
    .map((s) => s.trim())
    .filter((s) => [...s].length >= 2)
  function scanOwnerReplies() {
    const c = ctxOf()
    const windows = c.feedback.snapshot().windows
    if (!windows.length) return
    const ownerId = ctx.chat.owner()
    if (!ownerId) return
    let entries = []
    try {
      const days = hub.chatLogDays()
      for (const day of days.slice(-2)) entries = entries.concat(hub.chatLogOf(day))
    } catch { return }
    for (const w of windows) {
      const replies = entries.filter((e) => isOwnerRoom(ctx.root.config, e?.chatId) && e.who !== 'bot' && (Number(e.t) || 0) >= w.at)
      if (!replies.length) continue
      // 中危 8（集成审查）：判档收紧——只有「话头对得上这次行动」的私聊才算回应，
      // 主人在窗口里聊别的事不记 replied（否则 ignored 信号被稀释）。
      const kws = keywordsOf(w.text || '')
      const related = replies.filter((e) => {
        const t = String(e.text || '')
        return kws.some((k) => t.includes(k))
      })
      if (!related.length) continue // 窗口继续开着：真无关就等它到点记 ignored
      const last = related[related.length - 1]
      const text = String(last.text || '').trim()
      const perfunctory = text.length < 6 || /^(嗯+|哦+|好+|行+|噢+|哈+|6+|666+)[。！~\s]*$/i.test(text)
      c.feedback.recordResponse(w.id, perfunctory ? 'perfunctory' : 'replied')
    }
  }

  /** 恢复条件一（mention）自动检测（集成审查中危 7）：主人主动提及相关话题 → park 解封。 */
  function scanParkMentions() {
    const c = ctxOf()
    const park = c.feedback.snapshot().park || {}
    const tags = Object.keys(park)
    if (!tags.length) return
    const ownerId = ctx.chat.owner()
    if (!ownerId) return
    let entries = []
    try {
      const days = hub.chatLogDays()
      for (const day of days.slice(-2)) entries = entries.concat(hub.chatLogOf(day))
    } catch { return }
    const ownerMsgs = entries.filter((e) => isOwnerRoom(ctx.root.config, e?.chatId) && e.who !== 'bot')
    for (const tag of tags) {
      const sinceAt = park[tag]?.at || 0
      const hit = ownerMsgs.find((e) => (Number(e.t) || 0) >= sinceAt && String(e.text || '').includes(tag))
      if (hit) {
        c.feedback.resume(tag, 'mention')
        note({ kind: 'autotelic/resume-mention', args: { tag }, outcome: `主人主动提及相关话题，${tag} 解封` })
      }
    }
  }

  // ---------- 60s 心跳（接线层）：接管兜底 → 反馈维护 → 感知 → 排程 ----------
  ctx.setInterval(60_000, async () => {
    const s = settings()
    if (!s.enabled) return // 总开关关着：什么都不做（场景 1）
    // 接管兜底：主人手动把它改回 true → 压回去并留痕
    try {
      const flipped = findFlipped({ getConfig: () => ctx.root.config, backup: takeoverBackup() })
      if (flipped.length) {
        repressTakeover({ getConfig: () => ctx.root.config, setConfig: ctx.root.update, backup: takeoverBackup() })
        note({ kind: 'autotelic/takeover', args: { action: 'resuppress', targets: flipped.map((f) => f.id) }, outcome: '主人手动改回，接管期间被压回' })
        log.info?.(`自驱：接管兜底，压回 ${flipped.map((f) => f.id).join('、')}`)
      }
    } catch (error) { log.debug?.('自驱：接管兜底出错：', error?.message) }

    try {
      const c = ctxOf()
      c.feedback.tick() // 回应窗到期记 ignored、冷度半衰
      scanOwnerReplies() // 主人回话了（且话头对得上）→ replied/perfunctory 记账
      scanParkMentions() // 主人主动提及相关话题 → park 解封（恢复条件一）
      chatCollector.collect() // 聊天流水 → 观察
      emotionBridge.collect() // 情绪波动 → 观察（情绪也是经历）
      getBook().heartbeat('等待下一拍')
      if (igniteQueuedAt && Date.now() - igniteQueuedAt > 1000) {
        igniteQueuedAt = 0
        await schedule.ignite('沉淀完成').catch(() => {})
      }
      await schedule.tick()
    } catch (error) { log.debug?.('自驱：心跳出错：', error?.message) }
  }, '自主计划心跳')

  // ---------- 她的手（只在 system:autotelic* 的会话里出现） ----------
  const oldSkills = createSkills(ctx.dataDir())
  const userModulesDir = () => { try { return ctx.chat.modules.dir() } catch { return '' } }
  let envCache = null
  const resetEnvCache = () => { envCache = null }
  const probeFn = ctx.__autotelicTestHooks?.probePython || probePython
  const readEnv = () => { if (envCache == null) envCache = loadEnvCache(ctx.dataDir('env.json')); return envCache }
  const pythonEnv = async ({ force = false } : PythonEnvOptions = {}) => {
    const cached = readEnv()
    const s = settings()
    if (!force && envUsable(cached) && (!s.pythonBin || cached.source === 'configured')) return cached
    envCache = await probeFn({ configured: s.pythonBin })
    if (envCache) envCache.source = s.pythonBin ? 'configured' : 'probed'
    saveEnvCache(ctx.dataDir('env.json'), envCache)
    if (!envCache) log.info?.('自驱：本机没有探测到可用 Python，这项能力关闭')
    else log.info?.(`自驱：Python 用 ${envCache.bin}（${envCache.version}，${envCache.source === 'configured' ? '手填' : '自动探测'}）`)
    return envCache
  }
  const spend = (what) => {
    const bk = getBook()
    if (bk.actionsInLastHour() >= settings().budgetActionsPerHour) return { ok: false, message: `动作预算到顶（${settings().budgetActionsPerHour}/小时），这小时不再动手` }
    bk.recordAction()
    note({ kind: 'autotelic/tool', tool: what, outcome: '动作预算内' })
    return { ok: true }
  }
  const isHer = (where) => String(where?.chat?.chatId || '').startsWith('system:autotelic')
  const clip = (s, n) => { const t = String(s || ''); return t.length > n ? t.slice(0, n) + '…' : t }
  /** 安静时段判定（v5 口径：醒着窗口的补集）。 */
  const quietNow = () => {
    const cfg = scheduleConfig(settings())
    const q = quietOf(cfg)
    return inQuietHours(Date.now(), { quietStart: q.quietStart, quietEnd: q.quietEnd })
  }

  // 接管浏览模块（保留 v3 交付，主人手动点）
  const liveModuleIds = () => {
    try {
      const list = ctx.chat.modules.status()
      return list.filter((m) => m && m.running !== false).map((m) => m.id).filter(Boolean)
    } catch { return [] }
  }
  const takeoverProbe = () => probeTakeovers({ getConfig: () => ctx.root.config, liveIds: liveModuleIds(), extra: settings().takeoverExtra || [] })
  const takeoverBackup = () => {
    const current = settings()
    return current.takeover ? current.takenOver : {}
  }
  function repressIfNeeded() {
    const backup = takeoverBackup()
    if (!Object.keys(backup).length) return []
    const done = repressTakeover({ getConfig: () => ctx.root.config, setConfig: ctx.root.update, backup })
    if (done.length) {
      log.info?.(`自驱：恢复接管，重压 ${done.map((d) => d.id).join('、')}`)
      note({ kind: 'autotelic/takeover', args: { action: 'repress', targets: done }, outcome: '重启后恢复接管（幂等重压）' })
    }
    return done
  }
  repressIfNeeded()

  ctx.tool((where) => {
    if (!settings().enabled || !isHer(where)) return []
    return [
      ctx.defineTool({
        name: 'autotelic_note',
        description: '写一篇笔记到你自己的目录（notes/ 年月日-标题.md）。用于记录你查到的东西、想留给以后的想法。',
        properties: { title: { type: 'string', description: '标题（做文件名用）' }, text: { type: 'string', description: '正文' } },
        required: ['title', 'text'],
        execute: async ({ title, text }) => {
          const spendR = spend('autotelic_note')
          if (!spendR.ok) return spendR
          try {
            const day = new Date()
            const p2 = (n) => String(n).padStart(2, '0')
            const safe = String(title || '无题').replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 40) || '无题'
            mkdirSync(own('notes'), { recursive: true })
            const file = own('notes', `${day.getFullYear()}-${p2(day.getMonth() + 1)}-${p2(day.getDate())}-${safe}.md`)
            const { writeFileSync } = await import('node:fs')
            writeFileSync(file, `# ${title}\n\n${text}\n`, 'utf8')
            return { ok: true, message: `写好了：${file}` }
          } catch (error) { return { ok: false, message: `写不了：${error.message}` } }
        },
      }),
      ctx.defineTool({
        name: 'autotelic_run_python',
        description: '跑一段 Python 脚本（子进程，超时会杀，不继承主程序的任何密钥环境变量）。stdout 会回给你；要留产物就写到你目录的 out/ 附近。',
        properties: { code: { type: 'string', description: 'Python 3 源码' }, saveAs: { type: 'string', description: '可选：保存为技能（id，小写字母/数字/-）。跑成功会累计，连续 2 次成功就学会' } },
        required: ['code'],
        execute: async ({ code, saveAs }) => {
          const s = settings()
          if (!s.allowPython) return { ok: false, message: '「允许跑 Python 脚本」没开（主人关的）' }
          const env = await pythonEnv()
          if (!env || !env.pythonBin) return { ok: false, message: '本机没有可用 Python（这项能力关闭；面板「自主计划」页可手动填解释器路径）' }
          const spendR = spend('autotelic_run_python')
          if (!spendR.ok) return spendR
          const r: any = await runPython({ dir: ctx.dataDir(), pythonBin: env.pythonBin, code, timeoutMs: Number(s.scriptTimeoutMs) || 120000 })
          note({ kind: 'autotelic/python', tool: 'run_python', args: { bytes: String(code || '').length, saveAs: saveAs || '' }, outcome: r.ok ? 'ok' : (r.error || 'failed') })
          let skillMsg = ''
          if (saveAs && String(saveAs).trim()) {
            const saved: any = oldSkills.save({ id: saveAs, script: code })
            skillMsg = saved.ok ? `；技能「${saveAs}」${oldSkills.recordRun(saveAs, r.ok).status}` : `；技能没存上：${saved.why}`
          } else {
            const m = (oldSkills.list() || []).find((x) => { const g = oldSkills.get(x.id); return g && g.script === code && g.status !== 'learned' })
            if (m) skillMsg = `；技能「${m.id}」${oldSkills.recordRun(m.id, r.ok).status}`
          }
          return { ok: r.ok, message: `${r.ok ? '跑完了' : '没跑成'}（${r.ms}ms）${r.error ? '：' + r.error : ''}${r.stdout ? '\n输出：' + clip(r.stdout, 3000) : ''}${skillMsg}` }
        },
      }),
      ctx.defineTool({
        name: 'autotelic_write_module',
        description: '给自己写一个用户模块（扩展能力，升级不丢）。只能写你自己的模块目录；框架代码永远写不到。',
        properties: { id: { type: 'string', description: '模块 id（小写字母开头，小写字母/数字/-）' }, code: { type: 'string', description: 'index.mjs 完整内容，必须 export default 模块对象' } },
        required: ['id', 'code'],
        execute: async ({ id, code }) => {
          if (!settings().allowUserModules) return { ok: false, message: '「允许写用户模块」没开（主人关的）' }
          const dir = userModulesDir()
          if (!dir) return { ok: false, message: '拿不到用户模块目录（模块系统不可用）' }
          const spendR = spend('autotelic_write_module')
          if (!spendR.ok) return spendR
          const r = writeUserModule({ dir, id, code })
          note({ kind: 'autotelic/module', tool: 'write_module', args: { id }, outcome: r.ok ? 'ok' : r.why })
          return { ok: r.ok, message: r.ok ? `写好了 ${r.file}。${r.note}` : r.why }
        },
      }),
      ctx.defineTool({
        name: 'autotelic_propose_say',
        description: '你想对主人说一句话。不直接发：交给出站治理统筹排程；安静时段先攒着。说不说、怎么说由治理和你判断，但「想过要说」会留痕。',
        properties: { text: { type: 'string', description: '想说的话' }, reason: { type: 'string', description: '为什么现在想说' } },
        required: ['text'],
        execute: async ({ text, reason }) => {
          const body = clip(text, 2000)
          if (quietNow()) {
            const pending = readJsonSafe(own('say-pending.json'), [])
            pending.push({ at: Date.now(), text: body, reason: clip(reason, 200) })
            writeJsonSafe(own('say-pending.json'), pending.slice(-20))
            return { ok: true, message: '现在是安静时段，这句先攒着（没丢，安静结束再交给治理）' }
          }
          const r = await ctx.proactive.submit({ text: body, itemId: `say-${Date.now()}`, cause: { kind: 'background' } })
          note({ kind: 'autotelic/say', tool: 'propose_say', args: { reason: clip(reason, 120) }, outcome: r?.state || 'unknown' })
          if (!r || r.state === 'unsupported') return { ok: false, message: '出站治理没开成 broker 档，这句话送不出去（要主人把 outboundPolicy.tier 设为 broker）' }
          if (r.state === 'dropped') return { ok: false, message: `治理没放行：${r.reason || 'denied'}（可以攒着以后再说）` }
          return { ok: true, message: `交给出站治理了（${r.state}）` }
        },
      }),
      ctx.defineTool({
        name: 'autotelic_propose',
        description: '给主人写提案（proposals/）：想要新能力、想改框架、想加工具，都写在这里。你永远改不到框架代码（src/）。',
        properties: { title: { type: 'string' }, body: { type: 'string' } },
        required: ['title', 'body'],
        execute: async ({ title, body }) => {
          const safe = String(title || '无题').replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 40) || '无题'
          try {
            mkdirSync(own('proposals'), { recursive: true })
            const file = own('proposals', `${Date.now()}-${safe}.md`)
            const { writeFileSync } = await import('node:fs')
            writeFileSync(file, `# 提案：${title}\n\n${body}\n`, 'utf8')
            note({ kind: 'autotelic/proposal', args: { title: clip(title, 60) }, outcome: 'ok' })
            return { ok: true, message: `提案写好了：${file}` }
          } catch (error) { return { ok: false, message: `写不了：${error.message}` } }
        },
      }),
      ctx.defineTool({
        name: 'autotelic_modules',
        description: '看看现在有哪些模块装着、开着。你只能看到清单——每个模块的具体能力要等主人逐个接给你。',
        properties: {},
        execute: async () => {
          const list = (ctx.services.get('modules') as { list(): any[] } | null)?.list() ?? []
          const rows = list.filter((m) => m.kind !== 'adapter' && m.id !== 'autotelic')
            .map((m) => `${m.running ? '✓' : '✗'} ${m.id}${m.name && m.name !== m.id ? `「${m.name}」` : ''}${m.running ? '（开着，能力待接入）' : '（没开）'}`)
          return { ok: true, message: rows.join('\n') || '一个模块都没装' }
        },
      }),
    ]
  })

  const { run, skills } = registerRoutes({ auditDir, audit, auditWired, note, log, own, settings, observe, constraintFile, ctxOf, getBook, journal, exec, schedule, oldSkills, resetEnvCache, probeFn, readEnv, pythonEnv, quietNow, liveModuleIds, takeoverProbe, takeoverBackup, ctx })

  return {
    auditDir,
    schedule,
    observe,
    /** 决策环真身懒构造在 ctx（decisions.jsonl 按当前人格落位）；这里是稳定句柄。 */
    get planner() { return ctxOf().planner },
    exec,
    runRound,
    ctxOf,
    getBook,
    takeover: {
      probe: takeoverProbe,
      status: () => ({ on: Boolean(settings().takeover), ...takeoverView(takeoverBackup()) }),
      repress: repressIfNeeded,
    },
  }
}
// ---------- helpers（模块级，无状态） ----------

function readJsonSafe(file, fallback) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return fallback }
}
function writeJsonSafe(file, value) {
  try { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, JSON.stringify(value), 'utf8') } catch { /* 攒话失败不致命 */ }
}

/** 手动/定时一轮的消息文案。 */
