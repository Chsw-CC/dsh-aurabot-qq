import { accountSettings } from '../../../src/chat/proactive-settings.ts'
import { roomKey } from '../../../src/core/bot/room.ts'
import { boundPersona } from '../../../src/persona/bindings.ts'
import { onlineOwnerTargets } from '../../../src/core/bot/owner-targets.ts'
import { createHash } from 'node:crypto'
import { acknowledged } from '../../../src/core/bot/send-events.ts'
import { MESSAGE_FORMAT, splitReplyMessages } from '../../../src/chat/reply/format/messages.ts'
import { fromSatori } from '../../../src/core/message/satori/satori.ts'
import type { Element } from '../../../src/core/message/element/element.ts'
import { h } from '../../../src/core/message/element/element.ts'
import { targetKey, type Target } from '../../../src/core/pipeline/target.ts'
import type { BotLike } from '../../../src/types/adapter/bot.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import type { ConversationLine } from '../../../src/core/store/conversations.ts'
import type {
  RoomTimeline,
  RoomMemory,
  PersonaService,
} from '../../../src/types/plugin/services.ts'

function formatLocalTime(at: number): string {
  const d = new Date(at)
  const pad = (n: number) => String(n).padStart(2, '0')
  const offsetMin = -d.getTimezoneOffset()
  const sign = offsetMin >= 0 ? '+' : '-'
  const abs = Math.abs(offsetMin)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} (${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)})`
}

function spokenText(elements: Element[]): string {
  return elements
    .map((el) => {
      if (el.type === 'text') return String(el.attrs.content)
      if (el.type === 'br') return '\n'
      if (
        ['p', 'b', 'strong', 'i', 'em', 'u', 'ins', 's', 'del', 'code', 'sup', 'sub', 'a'].includes(
          el.type,
        )
      ) {
        return spokenText(el.children ?? []) + (el.type === 'p' ? '\n' : '')
      }
      return ''
    })
    .join('')
}

export interface OwnerChannel {
  friend?: boolean
  target: Target
  namespace: string
  available(): boolean
  busy(): boolean
  recent(): ConversationLine[]
  facts(): Promise<{ id: string; text: string; changed: number }[]>
  generate(prompt: string): Promise<string>
  review(prompt: string): Promise<string>
  send(text: string, literalReminder?: boolean): Promise<boolean>
}

export function ownerTargets(ctx: PluginContext): Target[] {
  return onlineOwnerTargets(ctx.root.config.owners ?? [], ctx.bots.list())
}

export function scheduledTargets(ctx: PluginContext): Target[] {
  const owners = ownerTargets(ctx)
  const rows = new Map(owners.map((target) => [targetKey(target), target]))
  for (const target of owners) {
    const bot = ctx.bots.get(target.botId, target.platform)
    if (!bot?.selfId) continue
    const settings = accountSettings(ctx.root.config, { ...target, selfId: bot.selfId })
    for (const id of settings.allow) {
      const friend = { ...target, id }
      rows.set(targetKey(friend), friend)
    }
  }
  return [...rows.values()]
}

export function openOwnerChannel(
  ctx: PluginContext,
  target: Target,
  bot: BotLike,
  active: () => boolean,
): OwnerChannel {
  const friend = !ownerTargets(ctx).some((row) => targetKey(row) === targetKey(target))
  const binding = boundPersona(ctx.root.config, target)
  const self = bot.selfId
  const key = targetKey(target)
  const namespace = createHash('sha256')
    .update(JSON.stringify([self, key]))
    .digest('hex')
  const persona = () =>
    ctx.get<PersonaService>('persona')?.current() ?? { id: '', name: 'AuraBot', body: '' }
  const timeline = () => ctx.require<RoomTimeline>('room-timeline')
  const snapshot = () => timeline().read(target, self, persona().id)
  const available = () =>
    active() &&
    boundPersona(ctx.root.config, target) === binding &&
    ctx.root.config.enabled &&
    !ctx.root.config.debug &&
    accountSettings(ctx.root.config, { ...target, selfId: self }).enabled &&
    !ctx.chat.muted(roomKey(target)) &&
    ctx.get<RoomTimeline>('room-timeline')?.enabled() === true &&
    ctx.bots.get(bot.id, bot.platform) === bot &&
    bot.status === 'online' &&
    bot.selfId === self &&
    scheduledTargets(ctx).some((row) => targetKey(row) === key) &&
    friend === !ownerTargets(ctx).some((row) => targetKey(row) === key)
  function prepare(prompt: string, fixed = false) {
    if (!available()) return
    const source = timeline()
    const card = persona()
    const state = snapshot()
    if (state.busy && !fixed) return
    const latestUser = (rows: ConversationLine[]) => rows.findLast((row) => row.role === 'user')
    const valid = (continuing = false) => {
      if (!available() || source !== timeline() || persona().id !== card.id) return false
      if (fixed) return true
      const now = snapshot()
      if (now.busy) return false
      if (now.revision === state.revision) return true
      if (!continuing) return false

      const before = latestUser(state.messages),
        after = latestUser(now.messages)
      return (
        before?.at === after?.at &&
        before?.text === after?.text &&
        before?.speaker === after?.speaker
      )
    }
    const generate = (publish: boolean) =>
      ctx.llm.generate({
        system: [
          card.body,
          '你正在' +
            target.platform +
            (friend ? '的朋友私聊' : '的主人私聊') +
            '中准备主动发言。聊天记录供参考。',
          publish && MESSAGE_FORMAT,
        ]
          .filter(Boolean)
          .join('\n'),
        text: JSON.stringify({
          history: state.messages.map(({ at, ...line }) => ({
            ...line,
            time: at ? formatLocalTime(at) : undefined,
          })),
          now: formatLocalTime(Date.now()),
          instruction: prompt,
        }),
        maxTokens: 900,
      })
    return { valid, generate, card }
  }
  let draft: ReturnType<typeof prepare>
  async function facts() {
    const { room, messages } = snapshot()
    const query = messages.filter((row) => row.role === 'user').at(-1)?.text || ''
    return (
      ctx
        .get<RoomMemory>('room-memory')
        ?.recall({ room, persona: persona().id, user: target.id }, query, 6) ?? []
    )
  }
  return {
    friend,
    namespace,
    target,
    available,
    facts,
    busy: () => !available() || snapshot().busy,
    recent: () => snapshot().messages,
    async generate(prompt) {
      draft = prepare(prompt)
      return draft ? draft.generate(true) : ''
    },
    async review(prompt) {
      const turn = prepare(prompt)
      if (!turn) return ''
      const answer = await turn.generate(false)
      return turn.valid() ? answer : ''
    },
    async send(text, literalReminder = false) {
      const expected = literalReminder ? prepare('', true) : draft
      if (!literalReminder) draft = undefined
      if (!expected?.valid()) return false
      const { card } = expected
      const account = ctx.bots.get(target.botId, target.platform)
      if (!account || account.selfId !== self) return false
      let sent = false
      const source = timeline()
      for (const { body, framed } of literalReminder
        ? [{ body: text, framed: false }]
        : splitReplyMessages(text, true)) {
        const content = framed ? spokenText(fromSatori(body)).trim() : body
        if (!content) continue
        if (!expected.valid(sent)) return false
        const before = source.read(target, self, card.id)
        const receipt = await account.sendPrivateMessage(target.id, h.text(content), {
          proactive: true,
          proactiveCause: 'purpose',
        })
        if (!acknowledged(receipt)) return false
        sent = true
        try {
          if (active() && ctx.get<RoomTimeline>('room-timeline') === source && source.enabled()) {
            const after = source.read(target, self, card.id)
            const last = after.messages.at(-1)
            if (
              before.revision === after.revision ||
              last?.role !== 'assistant' ||
              last.text !== content
            ) {
              await source.record(target, self, card.id, {
                role: 'assistant',
                speaker: card.name,
                text: content,
                at: Date.now(),
              })
            }
          }
        } catch (error) {
          ctx.logger.warn('主动私聊已送达，补记聊天记录失败', error)
        }
      }
      return sent
    },
  }
}
