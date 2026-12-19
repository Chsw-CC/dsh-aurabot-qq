import { isSharedRoom } from '../../../../src/core/bot/room.ts'

export function canUpdateChat(
  memory: { enabled?: boolean; chatImpression?: boolean },
  chat: { autoUpdate?: boolean } | undefined,
  chatId: string,
) {
  return isSharedRoom(chatId) && memory.enabled !== false &&
    memory.chatImpression !== false && chat?.autoUpdate !== false
}
