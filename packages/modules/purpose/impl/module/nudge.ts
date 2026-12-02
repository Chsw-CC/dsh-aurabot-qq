import { isRoutineDeparture } from '../engine/plan/materials.ts'
import { readJson, writeJson } from '../../../../../src/core/store/index.ts'
import { isSessionBackoff } from '../../../../../src/chat/session-backoff.ts'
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

import { MINUTE, MOOD_PREFIX, SILENCE, purposeConfig, cleanPurposeMessages } from './config.ts'

export function createNudge(deps: Record<string, any>) {
  const { channel, chatIdOf, nudgeFile, recentInbound, state, getConfig, hub, log } = deps
  // 追问：她问了一句、主人 15～40 分钟没回时轻轻追一句；只在真决定发之后写标记，安静时段与每日上限同正常回合。
  async function maybeNudge(cfg, config, state, now = Date.now()) {
    const su = cfg.speakUp || {}
    if (!cfg.enabled || !su.enabled || !config.nudge) return false
    const recentMessages = channel?.recent() || []
    const lb = channel ? recentMessages.findLast(row => row.role === 'assistant') : hub.lastBotToOwner
    if (!lb || channel?.busy()) return false
    const userAt = channel ? recentMessages.findLast(row => row.role === 'user')?.at || 0 : hub.lastOwnerChatAt
    const quietMs = now - (lb.at || 0)
    if (!lb.at || lb.at <= userAt) return false
    const flag = readJson(nudgeFile(), {})
    if (flag.nudgedFor === lb.at) return false
    // 问号在哪儿都算提问；吗/呢/嘛/没 必须落在句尾（「这算什么嘛 反正我也不着急 你先忙」不是提问）。
    if (!/[？?]|(?:吗|呢|嘛|没)$/.test(String(lb.text || '').trim())) return false
    if (!(quietMs > 15 * MINUTE && quietMs < 40 * MINUTE)) return false
    // 安静时段与每日上限：追问以前走的是 normalize 之前的老路径，两条闸门都没吃到。
    if (inQuietHours(now, config)) return false
    if (config.dailyMax > 0 && state.countToday >= config.dailyMax) return false
    if (!channel && hub.systemSessionCooldown?.('purpose-nudge')) return false
    // 抽空不发：这里必须直接返回，绝不能先写 nudgedFor——写了就等于永久消耗这条消息的追问机会。
    if (Math.random() >= 0.5) return true
    const owner = cfg.ownerName || '主人'
    const idle = Math.round(quietMs / MINUTE)
    const recent = recentInbound(cfg, '', 2)
    if (isRoutineDeparture(String(recent.at(-1)?.text ?? ''))) return false
    const recentBlock = recent.length
      ? `\n【${owner}最近真的对你说过的话（真实聊天记录，越靠后越新）】\n${
        recent.map((e) => `${owner}：${e.text.slice(0, 80)}`).join('\n')}\n`
      : ''
    const prompt = [
      `【系统提醒，不是${owner}说的话】你刚才跟${owner}说「${String(lb.text || '').slice(-60)}」，到现在 ${idle} 分钟没有回你。`,
      recentBlock,
      `这一轮不能用工具，把要发的话放在 <message> 和 </message> 内。有值得接续且仍未解答的话可以轻轻追一句；看过后文再决定，别猜对方此刻在做什么。觉得${owner}在忙就只回 ${SILENCE}。`,
      // time-context 串台的正本清源：静默时长只有下面这一个数字是真的，
      // 不许拿别的「距上次对话过了多久」来推算，否则又会说出「22 小时没回了」这种与事实不符的话。
      `注意：${idle} 分钟就是${owner}没回你的真实时长。不要用任何其它来源的「过了多久」来替代或叠加它，也不要把它说成更大的数。`,
    ].filter(Boolean).join('\n')
    // 决定要发了才落标记：这一轮没发生（让位/提交失败）时恢复成原值，这条消息还能再追一次。
    writeJson(nudgeFile(), { ...flag, nudgedFor: lb.at }) // 引擎状态文件会被 normalize 洗字段，追问标记单独存
    try {
      const outcome = await runNudgeTurn(cfg, prompt)
      if (outcome === 'busy') {
        writeJson(nudgeFile(), flag) // 让位给主人的正常对话：不消耗这次追问机会
        return false
      }
      // 追问本身也是在这个私聊里说的一句话：hub 在 deliverTurn 里会把 lastBotToOwner
      // 换成这条新话（src/chat/hub.js 里 `chatId === private:ownerQQ` 那个分支），
      // 而它发生在 onTurnEnd 之前，所以这里读到的已经是「她刚追出去的那句」。
      // 把 nudgedFor 推进到它上面：一句追问不会再成为下一条追问的由头（否则「人呢？」几十分钟后
      // 又满足条件，一路连环催）。真正的新消息（主人的回复、她之后别的话）时间戳不同，照常能追。
      if (outcome === 'sent') {
        const after = channel ? channel.recent().findLast(row => row.role === 'assistant')?.at : hub.lastBotToOwner.at
        if (after && after !== lb.at) writeJson(nudgeFile(), { ...flag, nudgedFor: after })
      }
      return true // sent / silent / unknown 都算追过（unknown 保守不回滚，避免双发）
    } catch (error) {
      writeJson(nudgeFile(), flag) // 抛错 = 这一轮没发生，不算追过
      if (isSessionBackoff(error)) return false
      log.warn?.('目的：追问出错：', error?.message)
      return false
    }
  }
  /**
   * 在目标私聊的真实会话里跑一轮追问：对外发言要在目标聊天的统一时间线里生成。
   *
   * 返回语义（决定调用方要不要回滚 nudgedFor）：
   *   · 'sent'     她真发出了话
   *   · 'silent'   她这轮决定沉默 —— 也算追过，不再重复打扰
   *   · 'busy'     让位/没提交起来：这一轮根本没发生，调用方回滚标记，下一分钟还能再追
   *   · 'unknown'  超时等结果不确定：**不回滚**，宁可少追一次也不能冒双发的险
   */
  async function runNudgeTurn(cfg, prompt) {
    if (channel) {
      if (channel.busy()) return 'busy'
      const text = cleanPurposeMessages(await channel.generate(prompt), {}, getConfig())
      if (!text) return 'silent'
      return await channel.send(text) ? 'sent' : 'unknown'
    }
    const chatId = chatIdOf(cfg)
    if (typeof hub.runTurnInChat !== 'function') {
      // 旧宿主没有这个入口：退回系统会话，但提示词里已经给了真实静默分钟数（见 maybeNudge 的说明）。
      const raw = await hub.runSystemTurn('purpose-nudge', 'QQ · 主动搭话（追问）', prompt, { timeoutMs: 120000, noTools: true })
      const text = cleanPurposeMessages(raw, { warn: (message) => log.warn?.(`目的：${message}`) }, getConfig())
      if (text) await hub.deliver(chatId, text, { userText: MOOD_PREFIX, modelReply: true }) // 不带 own:true，hub 桥接进下次对话
      return text ? 'sent' : 'silent'
    }
    // 在真私聊里生成：回复由 hub 的 turn/end 正常落地（logChat + saidElsewhere + 心情链路全复用），
    // 这里不要再 deliver 一次，否则会双发。
    const r = await hub.runTurnInChat(chatId, prompt, { noTools: true, timeoutMs: 120000, userText: MOOD_PREFIX, kind: 'purpose-nudge' })
    if (r && r.ok === true) return r.sent ? 'sent' : 'silent'
    // 只有「这一轮根本没发生」才允许回滚：busy 让位 / 提交失败。
    // 超时属于结果未知，回滚会导致下一分钟重追、可能双发，所以按已追过处理。
    if (r && (r.reason === 'busy' || r.reason === 'submit-failed' || r.reason === 'unsupported-chat')) return 'busy'
    return 'unknown'
  }
  return { maybeNudge }
}
