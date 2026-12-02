import { roomId, roomKey } from '../../../../../src/core/bot/room.ts'
import {
  DEFAULT_PURPOSE_CONFIG, PURPOSE_NEEDS, NEED_LABELS,
  normalizePurposeConfig, createPurposeState, normalizePurposeState,
  ensurePurposeDay, ensurePurposeSchedule, planNextFire, evaluatePurposeTick,
  markPurposeDelivered, markPurposeSkip, applyPurposeOutcome,
  collectMaterials, analyzePersona, deriveDrives, formGoalHypotheses, applyPersonaOverrides,
  inQuietHours,
  minePurposeSeeds, selectPurpose, buildPurposePrompt, parsePurposeMemo, emotionProfile,
  summarizePurposeState, recordOwnerReplyHours, formatMaterialLine,
} from '../engine/index.ts'

type RunOnceOptions = Partial<Record<'reason' | 'config' | 'state' | 'force' | 'friend', any>>
type BrokerReviewOptions = Partial<Record<'to' | 'text' | 'moduleId' | 'itemId', any>>

import { SILENCE, purposeConfig, cleanPurposeMessages } from './config.ts'

export function createBroker(deps: Record<string, any>) {
  const { moodOf, memoryOf, chatIdOf, getConfig, hub, log, mood, memory, personaText, channel } = deps
  // ---------- 代发决断（broker 档：模块经 api.proactive.submit 提交的内容先给引擎过目） ----------
  // 设计稿 §7「提交后由引擎全权决定」（feed 语义）：宿主投递器在发送前调用这里，
  // 引擎开一轮轻量「目的回合」：按当前目的/素材改写这句话，或选 [沉默] 不发。
  // 决断通过（有文本）→ 宿主走 hub.deliver 投递（自动落聊天流水 + saidElsewhere 桥接 + 心情链路）；
  // 决断沉默 / 引擎没开 / 生成出错 → 返回 false，宿主把条目按 dropped/failed 结算。
  // 注意这里不做额度预占：额度已经由 submit 过门闸时占掉了，决断只是内容把关。
  /**
   * 代发决断：返回 true = 按（可能改写后的）文本投递；false = 这条不发。
   * @param {{ to: string, text: string, moduleId?: string, itemId?: string }} input
   */
  async function brokerReview({ to, text, moduleId = '', itemId = '' } : BrokerReviewOptions = {}) {
    const cfg = getConfig()
    const config = purposeConfig(cfg)
    // 引擎没开就不过目：保持「门闸已放行即直发」的兜底语义（决断是增强，不是新闸门）
    if (!config.enabled) return { ok: true, send: true, text, reviewed: false }
    const target = String(to || '')
    const ownerKey = channel ? roomKey(channel.target) : chatIdOf(cfg)
    // 只对发往主人私聊的内容过目；别的接收人（白名单朋友等）各有各的额度，宿主直发
    if (target !== ownerKey) return { ok: true, send: true, text, reviewed: false }
    const srcModule = String(moduleId || '模块')
    const ownerName = cfg.ownerName || '主人'
    // ---- 审查上下文：人格 + 心情 + 相关记忆 + 人物档案 + 最近来往 ----
    // 刻意不给引擎排程/额度：代发审查不参考她自己的说话剩余时间。
    // 决断要「像不像她会说的话」，就必须让她看见自己是谁、现在什么心情、记着主人什么。
    const persona = (() => {
      try {
        const t = typeof personaText === 'function' ? String(personaText() || '').trim() : ''
        // 5000 字：人格卡后半段常是「怎么说话/怎么接话」的具体规则，截 1500 字会把最关键的判断依据切掉
        return t.slice(0, 5000)
      } catch { return '' }
    })()
    const moodLine = (() => {
      try {
        const m = moodOf()
        if (!m) return ''
        // contextLine 自带「你现在 X，因为 Y。这会影响你说话：Z」，比裸数字有用得多
        if (typeof m.contextLine === 'function') {
          const line = String(m.contextLine({ chatId: target }) || '').trim()
          if (line) return line
        }
        if (typeof m.state === 'function') {
          const st = m.state()
          if (st) return `（你现在心情 ${Number(st.value ?? 60)}/100（${st.label || ''}）。）`
        }
      } catch {}
      return ''
    })()
    // 相关记忆：按提交内容检索（不是随便抓最近五条），再由重要性补几条。
    //
    // 重要的顺序陷阱（2026-11-04 主人实测踩到）：
    // 浏览型模块的工作流是「先写记忆，再推送消息」，
    // 而代发决断发生在推送环节——此时读到的记忆，往往正是这条消息自己刚记下的草稿。
    // 如果把它当成「她之前已经跟主人讲过」，就会误判成「重复打扰」而沉默。
    // 所以这里必须区分「记下」与「说过」：记忆只说明她知道这件事，
    // 「有没有跟主人说过」一律以聊天流水为准（见下面的「你们最近聊过」与提示词规则）。
    const memLine = await (async () => {
      if (channel) return (await channel.facts()).slice(0, 8).map(fact => '· ' + fact.text.slice(0, 90)).join('\n')
      try {
        const mem = memoryOf()
        if (!mem) return ''
        const probe = String(text || '').slice(0, 200)
        const nowMs = Date.now()
        // 多路检索：原文 + 主人名字，命中合并去重（比单次检索更全）
        const queries = [probe]
        if (ownerName) queries.push(ownerName)
        const seen = new Set()
        const rows = []
        const push = (t, at, source) => {
          const s = String(t || '').trim()
          if (!s || seen.has(s)) return
          seen.add(s)
          rows.push({ text: s, at: Number(at) || 0, source: String(source || '') })
        }
        for (const q of queries) {
          try {
            if (typeof mem.recall !== 'function') break
            const hits = mem.recall(q, { limit: 8, about: '', where: '代发决断', shown: false, excludeAbout: '' }) || []
            for (const h of hits) {
              const it = h?.it || h || {}
              push(it.text, it.at, it.source)
            }
          } catch {}
        }
        if (rows.length < 6) {
          // 补：记忆库里重要性高的事（约定、关系、核心喜好）
          const more = (mem.list?.('') || [])
            .filter((x) => x && x.text && !x.invalidAt && !['hearsay', 'guess'].includes(x.status))
            .sort((a, b) => (Number(b.importance) || 0) - (Number(a.importance) || 0))
          for (const x of more) {
            if (rows.length >= 8) break
            push(x.text, x.at, x.source)
          }
        }
        const lines = rows.slice(0, 8).map((r) => {
          // 10 分钟内记下的标注「刚刚」：极可能是本条消息自己写进去的，不能当作「已经说过」
          const fresh = r.at > 0 && nowMs - r.at < 10 * 60 * 1000
          const when = fresh ? '（刚刚记下的，可能正是这条消息自己写的）' : ''
          return `· ${r.text.slice(0, 90)}${when}`
        })
        return lines.length ? `【她记得的事】\n${lines.join('\n')}` : ''
      } catch { return '' }
    })()
    // 人物档案 + 最近的私聊来往（判断「这条是不是已经说过了」「口吻对不对」）
    const profileLine = (() => {
      if (channel) return ''
      try {
        const mem = memoryOf()
        const p = mem?.personaPerson?.(roomId(ownerKey))
        if (!p) return ''
        const parts = []
        if (p.alias) parts.push(`你平时叫 TA「${p.alias}」`)
        if (p.persona) parts.push(`TA 是${String(p.persona).slice(0, 60)}`)
        if (p.handle) parts.push(`你们的相处：${String(p.handle).slice(0, 60)}`)
        return parts.length ? `关于${ownerName}：${parts.join('；')}` : ''
      } catch { return '' }
    })()
    const recentLine = (() => {
      if (channel) return '' // review() 随请求附上当前登录账号和人格的聊天记录。
      try {
        const days = hub.chatLogDays?.() || []
        const rows = []
        // 读两天：只看当天的话，凌晨刚过零点时最近 20 条会凑不满
        for (const day of days.slice(-2)) {
          for (const e of hub.chatLogOf?.(day) || []) {
            if (!e || e.forgottenAt) continue
            if (String(e.chatId) !== ownerKey) continue
            rows.push(e)
          }
        }
        // 20 条：决断要看得出「你们现在聊到哪、什么气氛」，8 条常常只够看到半截对话
        const tail = rows.slice(-20)
        if (!tail.length) return ''
        // 顺便判断：主人私聊流水里，她最近有没有真的发过几乎一样的内容（这才是「说过了」的硬证据）
        const norm = (s) => String(s || '').replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '').slice(0, 120)
        const probe = norm(text)
        let repeated = null
        if (probe && probe.length >= 8) {
          const recentBot = rows.filter((e) => e.who === 'bot').slice(-30)
          for (const e of recentBot) {
            const t = norm(e.text)
            if (!t) continue
            // 用「前 12 字相同」或「重合字占比高」粗略判重，够用且不误伤
            const head = probe.slice(0, 12)
            if ((head.length >= 8 && t.includes(head)) || t.slice(0, 12) === probe.slice(0, 12)) { repeated = e; break }
          }
        }
        const lines = tail.map((e) => `${e.who === 'bot' ? '你' : ownerName}：${String(e.text || '').replace(/\n/g, ' ').slice(0, 50)}`)
        const dupNote = repeated
          ? `\n（注意：你最近已经发过很像的话：「${String(repeated.text || '').replace(/\n/g, ' ').slice(0, 60)}」——这条如果再发就是重复打扰。）`
          : '\n（你在私聊里最近没发过几乎一样的内容。）'
        return `你们最近聊过（越靠后越新）：\n${lines.join('\n')}${dupNote}`
      } catch { return '' }
    })()
    const prompt = [
      `【系统提醒，不是${ownerName}说的话】模块「${srcModule}」想以你的名义私聊${ownerName}一条消息，原文如下：`,
      '━━━━━━━━━━━━',
      String(text || '').slice(0, 800),
      '━━━━━━━━━━━━',
      persona ? `【你是谁】\n${persona}\n` : '',
      moodLine ? `【你现在的心情】\n${moodLine}\n` : '',
      profileLine ? `【${ownerName}在你眼里】\n${profileLine}\n` : '',
      memLine ? `${memLine}\n` : '',
      recentLine ? `【${recentLine}】\n` : '',
      `你要决定的是：这条消息要不要以你的名义发给${ownerName}，发的话用什么口吻。`,
      '- 判断依据：像不像你说话、值不值得说、会不会让 TA 觉得烦或者误会（结合上面的人格、心情、记忆与最近聊天）。',
      '- 如果原文太生硬/太长/太书面/太像通知，就用你平时的口气改写；如果已经是你会说的话，就原样发。',
      '- 觉得没必要、时机不对、口吻不像你、容易引起误会，就不发。',
      '',
      '【重要：关于「是不是已经说过了」】',
      '- 「她记得的事」只说明你**知道**这件事，不等于你已经**讲过**给TA听。',
      '- 浏览模块的习惯是**先把看到的东西记进记忆，再推送消息**。',
      '  所以你看到「刚刚记下的」那条，很可能就是本条消息自己刚写进去的草稿，不是旧话重提。',
      '- 判断「这条已经讲过了」，只以【你们最近聊过】里**实际发出去的消息**为准：',
      '  那段里如果已经有几乎一样的话发给了TA，才算重复，才不发；记在记忆里但没出现在聊天里的，照发。',
      '',
      `（另：这与你自己的主动搭话计划无关，不影响你下次什么时候找${ownerName}，也不占你的说话次数。）`,
      '输出规则（只输出下面三种之一，不要解释）：',
      '· 原样发：只输出 原样',
      `· 改写后发：用 <message> 和 </message> 包住改写后的那句话（会原文转发给${ownerName}，不要加引号或前缀）`,
      `· 不发：只输出 ${SILENCE}`,
    ].filter(Boolean).join('\n')
    try {
      log.info?.(`目的（代发决断）：模块「${srcModule}」提交了「${String(text || '').slice(0, 30)}」`)
      const raw = channel ? await channel.review(prompt) : await hub.runSystemTurn('purpose-broker', '目的引擎（代发决断）', prompt, { timeoutMs: 120000, noTools: true })
      const verdict = String(raw ?? '').trim()
      const cleaned = verdict === '原样' ? verdict : cleanPurposeMessages(verdict, { warn: (message) => log.warn?.(`目的：${message}`) })
      // 原样代发 / 沉默 / 改写后的文本
      if (!cleaned || cleaned.replace(/\s/g, '').startsWith(SILENCE)) {
        log.info?.(`目的（代发决断）：模块「${srcModule}」这条决定不发`)
        return { ok: true, send: false, reviewed: true }
      }
      const finalText = /^原样$/.test(cleaned.trim()) ? String(text || '') : cleaned
      log.info?.(`目的（代发决断）：模块「${srcModule}」这条${finalText === String(text || '') ? '原样代发' : '改写后发'}`)
      return { ok: true, send: true, text: finalText, reviewed: true }
    } catch (error) {
      // 决断回合出错不能把门闸已放行的消息卡死：按原文放行（与门闸故障放行同一口径）
      if (channel && !channel.available()) return { ok: true, send: false, reviewed: false }
      log.warn?.('目的（代发决断）出错，按原文放行：', error?.message)
      return { ok: true, send: true, text: String(text || ''), reviewed: false }
    }
  }
  // 一轮结束后的心情上报（2026-11-17 改口径）：
  //   ① 情绪向量：把这一轮的情绪交给心情模块（mood.feel），它是唯一真相；
  //   ② 心情标量：按情绪表折算成 ±N 交给 mood.nudge（沿用旧口径，只是现在和向量同源）；
  //   ③ memo 里的【感受】喜/−喜（feelings.moodDelta ±10）叠加在标量之上。
  return { brokerReview }
}
