import { scopeOfRoom } from '../../bot/room.ts'
import { currentBotRef } from '../../module/context/bot-scope.ts'
import { currentPromptSources } from '../../../security/leak-guard.ts'

export interface UsageAccount {
  platform: string
  botId: string
  selfId?: string
}

export function accountKey({ platform, botId, selfId }: UsageAccount) {
  return platform === 'sandbox' ? '' : JSON.stringify([platform, botId, selfId || ''])
}

function chatScope(chat: string) {
  const room = scopeOfRoom(chat)
  if (room) return room
  const system = /^system:[^#]+#([^/]+)\/(.+)$/.exec(chat)
  if (!system) return
  try {
    return { platform: decodeURIComponent(system[1]), botId: decodeURIComponent(system[2]) }
  } catch {
    return
  }
}

export function legacyAccount(chat: string) {
  const scope = chatScope(chat)
  return scope ? accountKey(scope) : ''
}

export function usageAccount(chat: string, login?: (platform: string, botId: string) => string) {
  const ref = currentBotRef()
  const active = typeof ref === 'object' && ref?.platform && ref.botId ? ref : null
  const scope = chatScope(chat) || active || chatScope(currentPromptSources()?.chatId || '')
  if (!scope?.platform || !scope.botId) return ''
  const { platform, botId } = scope
  return accountKey({ platform, botId, selfId: login?.(platform, botId) })
}

export function resetKeys(account: UsageAccount, includeShared: boolean) {
  const keys = new Set([accountKey(account), accountKey({ ...account, selfId: '' })])
  if (includeShared) keys.add('')
  return keys
}
