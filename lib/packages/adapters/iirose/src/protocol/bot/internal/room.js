import { internalMethods } from "./base.js";
import { IIROSE_WSsend } from "../../utils/ws/index.js";
import { readJsonData } from "../../utils/utils.js";
import moveRoomFunction from "../../encoder/system/room/moveRoom.js";
import subscribeRoomFunction from "../../encoder/system/room/subscribeRoom.js";
import unsubscribeRoomFunction from "../../encoder/system/room/unsubscribeRoom.js";
export const roomMethods = internalMethods({
    async joinRoom(moveData) {
        await this.moveRoom(moveData.roomId, moveData.roomPassword);
    },
    async moveRoom(roomIdOrMoveData, roomPassword) {
        const moveData = typeof roomIdOrMoveData === 'string'
            ? { roomId: roomIdOrMoveData, roomPassword }
            : roomIdOrMoveData;
        const roomId = moveData.roomId;
        const password = moveData.roomPassword;
        if (!roomId) {
            return this.bot.loggerError('移动房间失败，未提供目标房间 ID');
        }
        if (this.bot.config.roomId === roomId) {
            return this.bot.loggerError('移动房间失败，当前已在目标房间');
        }
        const previousRoomId = this.bot.config.roomId;
        const previousRoomPassword = this.bot.config.roomPassword;
        this.bot.config.oldRoomId = previousRoomId;
        this.bot.config.roomId = roomId;
        this.bot.config.roomPassword = password;
        const response = await this.bot.sendAndWaitForResponse(moveRoomFunction(roomId, password), 'm', true);
        if (response !== 'm') {
            this.bot.config.oldRoomId = undefined;
            this.bot.config.roomId = previousRoomId;
            this.bot.config.roomPassword = previousRoomPassword;
            return this.bot.loggerError(`移动房间失败，目标房间: ${roomId}，回执: ${response ?? '超时'}`);
        }
        if (this.bot.wsClient) {
            await this.bot.wsClient.switchRoom();
            this.bot.loggerInfo(`移动到房间: ${roomId}`);
        }
    },
    getRoomId() {
        return this.bot.config.roomId;
    },
    async getRoomListFile() {
        return await readJsonData(this.bot, 'wsdata/roomlist.json');
    },
    async getRoomList() {
        return await readJsonData(this.bot, 'wsdata/roomlist.json');
    },
    async getRoomStateFile() {
        return await readJsonData(this.bot, 'wsdata/roomState.json');
    },
    subscribeRoom(roomId) {
        IIROSE_WSsend(this.bot, subscribeRoomFunction(roomId));
    },
    unsubscribeRoom(roomId) {
        IIROSE_WSsend(this.bot, unsubscribeRoomFunction(roomId));
    },
});
