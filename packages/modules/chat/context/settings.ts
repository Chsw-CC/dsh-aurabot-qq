import { AsyncLocalStorage } from 'node:async_hooks'
import { chatSettingsKey } from '../../../../src/chat/policy/room-settings.ts'
import { targetOfRoom } from '../../../../src/core/bot/room.ts'

export const chatSettingsScope = new AsyncLocalStorage<string>()
export function withChatSettings<T>(room: string, run: () => T): T {
  const target = targetOfRoom(room)
  return target ? chatSettingsScope.run(chatSettingsKey(target), run) : run()
}
