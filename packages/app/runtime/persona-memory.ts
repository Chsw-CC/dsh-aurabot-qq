import { isOwnerRoom } from '../../../src/core/config/owners.ts'
import { randomUUID } from 'node:crypto'
import { dataOwner, safeId } from '../../../src/persona/personas.ts'
import { confirmedChatDelivery } from '../../modules/chat-bridge/qq/turn/receipts.ts'

import { PERSONA_MEMORY_MODULE } from '../../../src/core/module/privileged.ts'

const capabilities = Object.freeze(['native-memory-view', 'confirmed-delivery'])
const maxRecentReceipts = 4096

const sameScope = (a, b) => Boolean(a && b && a.chatId === b.chatId && a.personaId === b.personaId && a.selfId === b.selfId)

/**
 * Beta preview for the currently selected persona and the owner's exact private chat.
 * The host keeps the transport side of this object. Modules get only forModule().
 */
export function createPersonaMemoryRuntime({ getConfig, selfIdOf }) {
  let subscription = null
  let nativePreview = null

  function scope(chatId) {
    const cfg = getConfig()
    const personaId = safeId(cfg.persona?.current)
    const selfId = String(selfIdOf(chatId) || '')
    if (cfg.safeMode || cfg.debug || !dataOwner(cfg) || !personaId || !isOwnerRoom(cfg, chatId)) return null
    return { chatId, personaId, selfId }
  }

  function validSubscription() {
    return subscription?.active() && sameScope(subscription.scope, scope(subscription.scope.chatId))
  }

  return {
    registerNativePreview(read) {
      nativePreview = read
      return () => {
        if (nativePreview === read) nativePreview = null
      }
    },
    forModule(active, track) {
      function requireScope(chatId) {
        if (!active()) throw new Error('人设记忆模块实例已停止')
        const allowed = scope(chatId)
        if (!allowed) throw new Error('当前聊天不在记忆预览范围内')
        return allowed
      }

      return Object.freeze({
        api: 1,
        state: 'preview',
        get capabilities() { return active() ? capabilities : [] },
        readNativeMemory(chatId, page) {
          const allowed = requireScope(chatId)
          return nativePreview?.(allowed, page) ?? null
        },
        onDelivery(chatId, listener) {
          const allowed = requireScope(chatId)
          if (!allowed.selfId) throw new Error('当前 Bot 身份尚未确认')
          if (typeof listener !== 'function') throw new TypeError('送达回执监听器必须是函数')
          if (validSubscription()) throw new Error('人设记忆已订阅送达回执')
          const entry = { active, scope: allowed, listener, seen: new Set(), id: randomUUID() }
          subscription = entry
          return track(() => {
            if (subscription === entry) subscription = null
            entry.seen.clear()
          })
        },
      })
    },
    captureDelivery(chatId, personaId, selfId) {
      const from = { chatId, personaId, selfId: String(selfId || '') }
      if (!validSubscription() || !sameScope(subscription.scope, from)) return null
      return Object.freeze({ ...from, subscriptionId: subscription.id })
    },
    confirmDelivery(chatId, messageId, from) {
      if (!validSubscription() || !from || subscription.id !== from.subscriptionId ||
          !sameScope(subscription.scope, from) || from.chatId !== chatId) return
      const receipt = confirmedChatDelivery(chatId, messageId, from.selfId)
      const { listener, seen } = subscription
      if (!receipt || seen.has(receipt.originId)) return
      seen.add(receipt.originId)
      if (seen.size > maxRecentReceipts) seen.delete(seen.values().next().value)
      // A consumer must never affect the result of an already-sent message.
      try { Promise.resolve(listener(receipt)).catch(() => {}) } catch {}
    },
  }
}
