import { roomKey } from '../../../src/core/bot/room.ts'
import { boundPersona } from '../../../src/persona/bindings.ts'
import { onlineOwnerTargets } from '../../../src/core/bot/owner-targets.ts'
import { createHash } from 'node:crypto'
import { acknowledged } from '../../../src/core/bot/send-events.ts'
import { h } from '../../../src/core/message/element/element.ts'
import { targetKey, type Target } from '../../../src/core/pipeline/target.ts'
import type { BotLike } from '../../../src/types/adapter/bot.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import type { ConversationLine } from '../../../src/core/store/conversations.ts'
import type { RoomTimeline, RoomMemory, PersonaService } from '../../../src/types/plugin/services.ts'

export interface OwnerChannel {
  target: Target
  namespace: string
  available(): boolean
  busy(): boolean
  recent(): ConversationLine[]
  facts(): { id: string; text: string; changed: number }[]
  generate(prompt: string): Promise<string>
  review(prompt: string): Promise<string>
  send(text: string): Promise<boolean>
}

export function ownerTargets(ctx: PluginContext): Target[] {
  return onlineOwnerTargets(ctx.root.config.owners ?? [], ctx.bots.list())
}

export function openOwnerChannel(ctx: PluginContext, target: Target, bot: BotLike, active: () => boolean): OwnerChannel {
  const binding = boundPersona(ctx.root.config, target)
  const self = bot.selfId
  const key = targetKey(target)
  const namespace = createHash('sha256').update(JSON.stringify([self, key])).digest('hex')
  const persona = () => ctx.get<PersonaService>('persona')?.current() ?? { id: '', name: 'AuraBot', body: '' }
  const timeline = () => ctx.require<RoomTimeline>('room-timeline')
  const snapshot = () => timeline().read(target, self, persona().id)
  const available = () => active() && boundPersona(ctx.root.config, target) === binding && ctx.root.config.enabled && !ctx.root.config.debug &&
    ctx.config.enabled !== false && !ctx.chat.muted(roomKey(target)) && ctx.get<RoomTimeline>('room-timeline')?.enabled() === true && ctx.bots.get(bot.id, bot.platform) === bot &&
    bot.status === 'online' && bot.selfId === self && ownerTargets(ctx).some(row => targetKey(row) === key)
  function prepare(prompt: string) {
    if (!available()) return
    const source = timeline()
    const card = persona()
    const state = snapshot()
    if (state.busy) return
    const valid = () => {
      if (!available() || source !== timeline() || persona().id !== card.id) return false
      const now = snapshot()
      return !now.busy && now.revision === state.revision
    }
    const generate = () => ctx.llm.generate({
      system: [card.body, '你正在' + target.platform + '的主人私聊中准备主动发言。聊天记录供参考。'].filter(Boolean).join('\n'),
      text: JSON.stringify({ history: state.messages, instruction: prompt }), maxTokens: 900,
    })
    return { valid, generate, card }
  }
  let draft: ReturnType<typeof prepare>
  function facts() {
    const { room, messages } = snapshot()
    const query = messages.filter(row => row.role === 'user').at(-1)?.text || ''
    return ctx.get<RoomMemory>('room-memory')?.recall({ room, persona: persona().id, user: target.id }, query, 6) ?? []
  }
  return {
    namespace, target, available, facts,
    busy: () => !available() || snapshot().busy,
    recent: () => snapshot().messages,
    async generate(prompt) {
      draft = prepare(prompt)
      return draft ? draft.generate() : ''
    },
    async review(prompt) {
      const turn = prepare(prompt)
      if (!turn) return ''
      const answer = await turn.generate()
      return turn.valid() ? answer : ''
    },
    async send(text) {
      const expected = draft
      draft = undefined
      if (!expected?.valid()) return false
      const { card } = expected
      const account = ctx.bots.get(target.botId, target.platform)
      if (!account || account.selfId !== self) return false
      const receipt = await account.sendPrivateMessage(target.id, h.text(text), { proactive: true, proactiveCause: 'purpose' })
      if (!acknowledged(receipt)) return false
      if (active() && ctx.get<RoomTimeline>('room-timeline')?.enabled()) timeline().record(target, self, card.id,
        { role: 'assistant', speaker: card.name, text, at: Date.now() })
      return true
    },
  }
}
