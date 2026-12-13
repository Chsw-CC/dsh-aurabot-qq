import { AsyncLocalStorage } from 'node:async_hooks';
import { chatSettingsKey } from "../../../../src/chat/policy/room-settings.js";
import { targetOfRoom } from "../../../../src/core/bot/room.js";
export const chatSettingsScope = new AsyncLocalStorage();
export function withChatSettings(room, run) {
    const target = targetOfRoom(room);
    return target ? chatSettingsScope.run(chatSettingsKey(target), run) : run();
}
