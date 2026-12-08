import { isPrivateRoom } from '../../../../src/core/bot/room.ts'
// 聊天流水：写一行、按天读、删一天、重启后回捞主动发言。
// 只依赖传进来的取配置 / 取目录 / 清理规则，不碰 hub 的其他状态。

import type { MessageLog } from '../../../../src/core/store/messages.ts'
import { redact } from '../../../../src/core/support/log/redact.ts'
import { parseMemoryCommand } from '../../../../src/chat/memory-text.ts'
import { cleanOutboundText } from '../../../../src/chat/reply/index.ts'
import { simulationStore } from '../context/context.ts'
import { chatImageRefs } from '../context/context.ts'

/** 写一条聊天流水。 */
export interface LogChatOptions {
  /** 来自哪个平台（记忆模块据此区分来源） */
  via?: string
  /** 这条消息的时间戳；缺省用现在 */
  at?: number
  /** 这一段互动涉及的 QQ 号（面板回放用） */
  interaction?: unknown[]
  originId?: string
  proactive?: string
  images?: unknown[]
  mid?: string
}

/** 主动发言的标记参数。 */
export interface NoteProactiveOptions {
  proactiveCause?: string
}

export interface ChatLogDeps {
  logIdentity?: () => { selfId?: string; personaId?: string }
  getConfig: () => any
  log: any
  hooks?: any
  /** chatId → 别处安排她说的话 */
  saidElsewhere: Map<string, Array<{ at: number; text: string }>>
  /** chatId → 已从流水回捞过的最大时间戳 */
  proactiveLogAt: Map<string, number>
  isBeforeMemoryReset: (chatId: string, uid?: string, at?: number) => boolean
  forgottenAt?: (row: Record<string,any>) => number
  openLog: (persona?: string) => Promise<MessageLog>
  snapshot: (pid?:string) => MessageLog | undefined
  chatDir: (pid?: string) => string
  chatMemoryCutoff: (chatId: string, uid?: string) => number
  cleaningFor: (chatId: string) => any
}

export function createChatLog(deps: ChatLogDeps) {
  const { getConfig, log, hooks, saidElsewhere, proactiveLogAt, isBeforeMemoryReset, openLog, chatDir, chatMemoryCutoff, cleaningFor } = deps
  let revision = 0

  async function logChat(chatId: string, who: string, text: string, uid = '', { via, at, interaction, originId, proactive, images, mid }: LogChatOptions = {}) {
    // 模块「模拟测试」的 simulation 上下文：只回放给面板看，不能写真实聊天流水。
    if (simulationStore.getStore() || isBeforeMemoryReset(String(chatId), uid, at ?? Date.now())) return false
    // 调试模式：不写聊天流水，只进插件日志。流水是长期记忆的原料，写了就等于把调试对话记进记忆。
    if (getConfig().debug) {
      log.info(`[调试] ${who}${uid ? '（' + uid + '）' : ''} → ${chatId}：${String(text || '').slice(0, 300)}`)
      return
    }
    try {
      // noteVia 直接写入其他平台的流水；QQ 回复已在投递路径清洗。
      if (who === 'bot' && via) {
        text = cleanOutboundText(text, cleaningFor(chatId))
        if (!text.trim()) return false
      }
      const timestamp = Number(at) > 0 && Number.isFinite(Number(at)) && Number.isFinite(new Date(Number(at)).getTime()) ? Number(at) : Date.now()
      const d = new Date(timestamp)
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const forgotten = isPrivateRoom(chatId) && getConfig().memory?.enabled && getConfig().memory?.instantCommands !== false && parseMemoryCommand(text)?.action === 'forget'
      const pics = chatImageRefs(images)
      const row = { t: timestamp, chatId, who, ...deps.logIdentity?.(), ...(uid ? { uid: String(uid) } : {}), text: redact(String(text).slice(0, 500)), ...(mid ? { mid: String(mid) } : {}), ...(pics.length ? { images: pics } : {}), ...(via ? { via } : {}), ...(proactive ? { proactive } : {}), ...(interaction?.length ? { interaction: [...new Set(interaction.map(String))] } : {}), ...(forgotten ? { forgottenAt: Date.now() } : {}) }
      await (await openLog()).append(day, row)
      revision++
      try { hooks?.journal?.({ ...row, ...(originId ? { originId } : {}) }) } catch (error) { log.warn('流水通知失败：', error.message) }
      return true
    } catch (error) {
      log.warn('写入聊天流水失败：', error.message)
      return false
    }
  }

  /** 她在 QQ 之外说的话：记进这个聊天，对方在 QQ 回她时她知道在接哪句。 */
  async function noteSaid(chatId: string, text: string) {
    await logChat(chatId, 'bot', text)
    saidElsewhere.set(chatId, [...(saidElsewhere.get(chatId) || []), { at: Date.now(), text: String(text).slice(0, 300) }].slice(-5))
  }

  /**
   * 主动发出的话（刷B站分享、群分享、私聊问询……）也要在目标聊天留痕：
   * 写一条聊天流水 + 记进「别处说过」桥接，主人下次在这个聊天里接话时她才知道自己刚发过什么。
   * 只在该条消息真发出去之后调用；调试模式、补发队列、失败都不记。
   */
  async function noteProactive(chatId: string, message: any, opts: NoteProactiveOptions = {}) {
    const said = (Array.isArray(message) ? message : [])
      .map((s) => {
        const type = s && s.type
        if (type === 'text') return String(s.attrs?.content ?? s.data?.text ?? '')
        if (type === 'image') return '[图片]'
        if (type === 'file') return '[文件]'
        if (type === 'voice' || type === 'record') return '[语音]'
        return ''
      })
      .filter(Boolean)
      .join(' ')
      .trim()
    if (!said) return
    // 用独立字段 proactive 标记，不占 via —— via 在记忆模块里是「来自哪个平台」的语义
    await logChat(chatId, 'bot', said, '', { proactive: String(opts.proactiveCause || 'proactive') })
    saidElsewhere.set(chatId, [...(saidElsewhere.get(chatId) || []), { at: Date.now(), text: said.slice(0, 300) }].slice(-5))
  }

  function chatLogDays(pid?:string) {
    return deps.snapshot(pid)?.snapshotDays() ?? []
  }

  async function ensureChatLog(pid?: string) {
    try {
      await openLog(pid)
      return true
    } catch {
      return false
    }
  }

  async function deleteChatLog(day:string, pid?:string) {
    await (await openLog(pid)).remove(day)
    revision++
  }

  function visibleRows(rows:Record<string,any>[]) {
    return rows.map(row => {
      const cutoff = chatMemoryCutoff(String(row.chatId || ''), row.uid)
      const hiddenAt = row.forgottenAt || ((Number(row.t) || 0) <= cutoff && cutoff) || deps.forgottenAt?.(row)
      return hiddenAt ? { ...row, text:'', forgottenAt:hiddenAt } : row
    })
  }
  function chatLogOf(day:string, pid?:string) {
    return visibleRows(deps.snapshot(pid)?.snapshot(day) ?? [])
  }
  async function readChatLog(day:string, pid?:string) {
    return visibleRows(await (await openLog(pid)).read(day))
  }

  // 重启后把「主动发出过」（带 proactive 标记）的 bot 行捞回来，同一个聊天只补一次。
  const proactiveQueried = new Set<string>()
  function proactiveFromChatLog(chatId: string) {
    if (proactiveQueried.has(chatId)) return []
    proactiveQueried.add(chatId)
    const since = Math.max(Date.now() - 24 * 3600_000, proactiveLogAt.get(chatId) || 0)
    const days = [0, 1].map((n) => {
      const d = new Date(Date.now() - n * 86400_000)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    })
    const rows = [...new Set(days)].flatMap(day => chatLogOf(day))
      .filter((r) => r && r.chatId === chatId && r.who === 'bot' && r.proactive && !r.forgottenAt && Number(r.t) > since)
      .sort((a, b) => Number(a.t) - Number(b.t))
      .slice(-5)
    if (!rows.length) return []
    proactiveLogAt.set(chatId, Number(rows[rows.length - 1].t))
    return rows.map((r) => ({ at: Number(r.t), text: String(r.text || '') }))
  }

  return {
    logChat, readChatLog, ensureChatLog, noteSaid, noteProactive, chatLogDays, deleteChatLog, chatLogOf, proactiveFromChatLog,
    bumpRevision: () => { revision++ },
    revision: () => revision,
  }
}
