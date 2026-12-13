import { roomKey } from "../../../src/core/bot/room.js";
export const journalRoom = (target) => roomKey(target);
export function createPluginJournal(log) {
    return {
        async read(target, day) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(day))
                throw Error('日期格式应为 YYYY-MM-DD');
            const room = journalRoom(target);
            return (await log.readChatLog(day))
                .filter((row) => row.chatId === room && !row.forgottenAt)
                .map(({ t, who, text, uid }) => ({ target: { ...target }, t, who, text, userId: uid }));
        },
        async append(target, who, text, userId) {
            return (await log.logChat(journalRoom(target), who, text, userId)) === true;
        },
    };
}
