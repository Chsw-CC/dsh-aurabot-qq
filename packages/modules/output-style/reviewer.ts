import { randomUUID } from 'node:crypto'
import type { Element } from '../../../src/types/core/element.ts'
import type { SendEvent } from '../../../src/core/bot/send-events.ts'
import type { AskModelHistoryItem } from '../../../src/core/llm/index.ts'
import { boundPersona } from '../../../src/persona/bindings.ts'
import { currentPersona } from '../../../src/persona/personas.ts'
import type { ToneSettings } from './settings.ts'

export interface PersonaBrief {
  id: string
  name: string
  summary: string
}

export interface ReviewerAskOptions {
  system: string
  text: string
  history: AskModelHistoryItem[]
  sessionId: string
  maxTokens: number
  temperature: number
}

export type ReviewerAsk = (options: ReviewerAskOptions) => Promise<string>

export interface ReviewResult {
  approved: boolean
  changed: boolean
  text: string
  turn: number
  persona: PersonaBrief
  skipped?: boolean
  reviewedCount?: number
}

export type ReviewTargetKind = 'text' | 'voice' | 'forward'

export interface ReviewTarget {
  kind: ReviewTargetKind
  text: string
  apply: (rewritten: string) => void
}

interface ReviewSession {
  sessionId: string
  fingerprint: string
  history: AskModelHistoryItem[]
  turns: number
  lastUsedAt: number
}

const IDLE_RESET_MS = 30 * 60_000
const MAX_SESSIONS = 64
const DEFAULT_TIMEOUT_MS = 15_000
const FALLBACK_SUMMARY = '说话自然、像真实朋友在手机上聊天，避免客服套话、生硬分点和机械腔。'

function collectInlineText(nodes: Element[] | undefined): string {
  if (!Array.isArray(nodes) || !nodes.length) return ''
  let out = ''
  for (const node of nodes) {
    if (!node) continue
    if (node.type === 'text') out += String(node.attrs?.content ?? '')
    else if (node.type === 'br') out += '\n'
    else if (node.children?.length) out += collectInlineText(node.children)
  }
  return out
}

export function collectReviewTargets(elements: Element[] | undefined): ReviewTarget[] {
  if (!Array.isArray(elements) || !elements.length) return []
  const targets: ReviewTarget[] = []

  const walk = (list: Element[], insideForward: boolean) => {
    let index = 0
    while (index < list.length) {
      const element = list[index]
      if (!element) {
        index += 1
        continue
      }
      if (element.type === 'text') {
        let end = index + 1
        while (end < list.length && (list[end]?.type === 'text' || list[end]?.type === 'br')) {
          end += 1
        }
        while (end > index + 1 && list[end - 1]?.type === 'br') {
          end -= 1
        }
        const slice = list.slice(index, end)
        const raw = slice
          .map((node) => (node.type === 'br' ? '\n' : String(node.attrs?.content ?? '')))
          .join('')
        const trimmed = raw.trim()
        if (trimmed) {
          const leading = raw.match(/^\s*/)?.[0] ?? ''
          const trailing = raw.match(/\s*$/)?.[0] ?? ''
          const hasBr = slice.some((node) => node.type === 'br')
          const firstNode = slice[0]
          const count = slice.length
          targets.push({
            kind: insideForward ? 'forward' : 'text',
            text: trimmed,
            apply: (rewritten: string) => {
              const nextFull = leading + rewritten + trailing
              const pos = list.indexOf(firstNode)
              if (pos < 0) return
              if (!hasBr) {
                list.splice(pos, count, { type: 'text', attrs: { content: nextFull } })
                return
              }
              const lines = nextFull.split('\n')
              const replacement: Element[] = []
              for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
                if (lineIndex > 0) replacement.push({ type: 'br', attrs: {} })
                if (lines[lineIndex])
                  replacement.push({ type: 'text', attrs: { content: lines[lineIndex] } })
              }
              list.splice(pos, count, ...replacement)
            },
          })
        }
        index = end
        continue
      }
      if (element.type === 'voice') {
        if (!element.attrs?.url && !element.attrs?.file) {
          const fromChildren = Array.isArray(element.children) && element.children.length > 0
          const raw = fromChildren
            ? collectInlineText(element.children)
            : typeof element.attrs?.content === 'string'
              ? element.attrs.content
              : typeof element.attrs?.text === 'string'
                ? element.attrs.text
                : ''
          const trimmed = raw.trim()
          if (trimmed) {
            const attrKey = typeof element.attrs?.content === 'string' ? 'content' : 'text'
            targets.push({
              kind: 'voice',
              text: trimmed,
              apply: (rewritten: string) => {
                if (fromChildren) {
                  element.children = [{ type: 'text', attrs: { content: rewritten } }]
                } else {
                  element.attrs = { ...element.attrs, [attrKey]: rewritten }
                }
              },
            })
          }
        }
        index += 1
        continue
      }
      if (element.type === 'forward') {
        if (element.children?.length) walk(element.children, true)
        index += 1
        continue
      }
      if (element.type === 'message') {
        if (element.children?.length) walk(element.children, insideForward)
        index += 1
        continue
      }
      index += 1
    }
  }

  walk(elements, false)
  return targets
}

export function resolvePersonaBrief(
  cfg: Record<string, any> | undefined,
  target?: SendEvent['target'],
  userId = '',
): PersonaBrief {
  const personaId = target
    ? boundPersona(cfg || {}, target, userId)
    : String(cfg?.persona?.current || '')
  const persona = currentPersona(personaId)
  if (!persona) {
    return { id: personaId || 'default', name: '默认人格', summary: FALLBACK_SUMMARY }
  }
  const desc = String(persona.description || '')
    .replace(/\s+/g, ' ')
    .trim()
  const fallbackBody = String(persona.body || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240)
  return {
    id: persona.id || personaId || 'default',
    name: String(persona.name || persona.id || '默认人格').trim(),
    summary: desc || fallbackBody || FALLBACK_SUMMARY,
  }
}

export function isApprovalReply(raw: string): boolean {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^`+|`+$/g, '')
    .trim()
  if (!cleaned) return false
  return /^(?:true|yes|ok|pass|approved|是|符合|通过|无需修改|不用修改|不用改)[。！!.,，\s]*$/i.test(
    cleaned,
  )
}

function cleanRewrittenText(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^(?:改写后|修改后|润色后|输出|回复)\s*[：:]\s*/, '')
    .trim()
  if (!cleaned || /^(?:false|no|否|不符合)[。！!.,，\s]*$/i.test(cleaned)) return ''
  return cleaned
}

export function buildReviewSystem(settings: ToneSettings): string {
  const strengthDesc = {
    light: '轻度润色：保持原句节奏，只去掉明显客服腔、模板句和生硬书面语。',
    normal: '中度润色：更贴近真实手机聊天短句和人格口吻，去掉套话与多余总结。',
    max: '深度润色：充分贴合人格说话习惯，可适当拆句与加入自然口语停顿，但不要过度做作。',
  }[settings.strength]
  const marksDesc =
    settings.marks === 'off'
      ? '尽量少加额外语气词。'
      : {
          light: '可偶尔保留或点缀少量自然语气词。',
          normal: '可适度使用符合人格的口语语气词。',
          max: '可按人格特点更自然地使用口语语气词，但别每句堆砌。',
        }[settings.marks]
  const grammarDesc = settings.grammar
    ? '顺手修正明显的错别字或别扭语病。'
    : '除非严重不通顺，不刻意纠偏原本的口语习惯。'
  return [
    '你是聊天机器人的「人格输出风格审核器」，在一个持续对话中逐条审核即将发出的文本、语音或合并转发语言内容。',
    '首轮消息会提供【人格简述】与待发送内容；后续轮次只提供新的待发送内容，请持续沿用同一人格标准判断，不要要求重发人格简述。',
    '若是【待发送语音内容】，改写后需保持适合口语朗读的自然表达，不要加入 Markdown 语法或颜文字/表情符号。',
    '判断标准：检查待发送内容是否符合该人格的口吻与聊天习惯，是否存在明显 AI/客服腔（如“非常理解”“首先/其次/总的来说”“希望以上建议对你有帮助”、机械敬语、空泛总结）。',
    `润色偏好：${strengthDesc}${marksDesc}${grammarDesc}`,
    '严格遵守以下输出格式：',
    '1. 如果待发送内容已经符合人格预期且足够自然（或属于事实报错、代码、纯链接、命令回执等不应改写的内容）：只输出 true，不要加任何解释、引号或标点。',
    '2. 如果不符合人格预期或人机味过重：直接输出改写后的最终文本本身，必须保留原意、事实、数字、专有名词、链接和代码，不要加引号、前缀或解释。',
  ].join('\n')
}

export function formatFirstTurn(
  persona: PersonaBrief,
  text: string,
  kind: ReviewTargetKind = 'text',
): string {
  const label = kind === 'voice' ? '【待发送语音内容】' : '【待发送内容】'
  return `【人格简述】\n名称：${persona.name}\n简述：${persona.summary}\n\n${label}\n${text}`
}

export function formatFollowupTurn(text: string, kind: ReviewTargetKind = 'text'): string {
  const label = kind === 'voice' ? '【待发送语音内容】' : '【待发送内容】'
  return `${label}\n${text}`
}

export function createStyleReviewer(options: {
  ask: ReviewerAsk
  logger?: { warn?: (...args: unknown[]) => void }
  now?: () => number
  timeoutMs?: number
}) {
  const { ask, logger, now = () => Date.now(), timeoutMs = DEFAULT_TIMEOUT_MS } = options
  const sessions = new Map<string, ReviewSession>()
  const queues = new Map<string, Promise<unknown>>()

  function pruneSessions(currentTime: number) {
    if (sessions.size <= MAX_SESSIONS) return
    for (const [key, entry] of sessions) {
      if (currentTime - entry.lastUsedAt > IDLE_RESET_MS) sessions.delete(key)
    }
    while (sessions.size > MAX_SESSIONS) {
      const oldest = sessions.keys().next().value
      if (oldest === undefined) break
      sessions.delete(oldest)
    }
  }

  async function runWithTimeout(task: Promise<string>): Promise<string | null> {
    task.catch(() => {})
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        task,
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), timeoutMs)
        }),
      ])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  async function review(input: {
    key: string
    persona: PersonaBrief
    text: string
    kind?: ReviewTargetKind
    settings: ToneSettings
    ephemeral?: boolean
  }): Promise<ReviewResult> {
    const { key, persona, text, kind = 'text', settings, ephemeral = false } = input
    const fingerprint = [
      persona.id,
      persona.name,
      persona.summary,
      settings.strength,
      settings.marks,
      String(settings.grammar),
    ].join('\0')

    const execute = async (): Promise<ReviewResult> => {
      const currentTime = now()
      let session = ephemeral ? undefined : sessions.get(key)
      const expired =
        !session ||
        session.fingerprint !== fingerprint ||
        session.turns >= settings.maxHistoryTurns ||
        currentTime - session.lastUsedAt > IDLE_RESET_MS

      if (expired) {
        session = {
          sessionId: `aurabot-output-style-${randomUUID()}`,
          fingerprint,
          history: [],
          turns: 0,
          lastUsedAt: currentTime,
        }
        if (!ephemeral) {
          sessions.set(key, session)
          pruneSessions(currentTime)
        }
      }

      const isFirstTurn = session.history.length === 0
      const userTurn = isFirstTurn
        ? formatFirstTurn(persona, text, kind)
        : formatFollowupTurn(text, kind)
      const system = buildReviewSystem(settings)
      const maxTokens = Math.min(1200, Math.max(256, text.length * 3))

      try {
        const raw = await runWithTimeout(
          ask({
            system,
            text: userTurn,
            history: [...session.history],
            sessionId: session.sessionId,
            maxTokens,
            temperature: 0.3,
          }),
        )
        if (raw === null) {
          logger?.warn?.('输出风格审核超时，按原文发送')
          return {
            approved: true,
            changed: false,
            text,
            turn: session.turns,
            persona,
            skipped: true,
          }
        }
        const trimmed = String(raw || '').trim()
        if (!trimmed) {
          return {
            approved: true,
            changed: false,
            text,
            turn: session.turns,
            persona,
            skipped: true,
          }
        }
        session.lastUsedAt = now()
        if (isApprovalReply(trimmed)) {
          session.history.push(
            { role: 'user', text: userTurn },
            { role: 'assistant', text: 'true' },
          )
          session.turns += 1
          return { approved: true, changed: false, text, turn: session.turns, persona }
        }
        const rewritten = cleanRewrittenText(trimmed)
        if (!rewritten) {
          return {
            approved: true,
            changed: false,
            text,
            turn: session.turns,
            persona,
            skipped: true,
          }
        }
        session.history.push(
          { role: 'user', text: userTurn },
          { role: 'assistant', text: rewritten },
        )
        session.turns += 1
        return {
          approved: false,
          changed: rewritten !== text,
          text: rewritten,
          turn: session.turns,
          persona,
        }
      } catch (error) {
        logger?.warn?.(
          '输出风格审核失败，按原文发送：',
          error instanceof Error ? error.message : String(error),
        )
        return { approved: true, changed: false, text, turn: session.turns, persona, skipped: true }
      }
    }

    if (ephemeral) return execute()
    const previous = queues.get(key) ?? Promise.resolve()
    const next = previous.then(execute, execute)
    const settled = next.then(
      () => {},
      () => {},
    )
    queues.set(key, settled)
    void settled.finally(() => {
      if (queues.get(key) === settled) queues.delete(key)
    })
    return next
  }

  return {
    review,
    clear: () => {
      sessions.clear()
      queues.clear()
    },
    size: () => sessions.size,
  }
}

export async function reviewBeforeSend(
  event: SendEvent,
  deps: {
    settings: ToneSettings
    cfg?: Record<string, any>
    reviewer: ReturnType<typeof createStyleReviewer>
    resolvePersona?: (
      cfg: Record<string, any> | undefined,
      target?: SendEvent['target'],
      userId?: string,
    ) => PersonaBrief
  },
): Promise<ReviewResult | null> {
  if (!deps.settings.toneEnabled) return null
  const targets = collectReviewTargets(event.elements)
  if (!targets.length) return null
  const resolve = deps.resolvePersona ?? resolvePersonaBrief
  const persona = resolve(
    deps.cfg,
    event.target,
    event.type === 'private' ? event.userId || event.target?.id || '' : '',
  )
  const key = `${event.platform || 'unknown'}:${event.botId || 'default'}:${persona.id}`
  let lastResult: ReviewResult | null = null
  let anyChanged = false
  let allApproved = true
  let allSkipped = true
  for (const target of targets) {
    const result = await deps.reviewer.review({
      key,
      persona,
      text: target.text,
      kind: target.kind,
      settings: deps.settings,
    })
    lastResult = result
    if (!result.approved) allApproved = false
    if (!result.skipped) allSkipped = false
    if (result.changed && result.text.trim()) {
      target.apply(result.text)
      anyChanged = true
    }
  }
  if (!lastResult) return null
  return {
    ...lastResult,
    approved: allApproved,
    changed: anyChanged,
    ...(allSkipped ? { skipped: true } : { skipped: undefined }),
    reviewedCount: targets.length,
  }
}
