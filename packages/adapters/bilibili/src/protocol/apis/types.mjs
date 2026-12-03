// src\bilibiliAPI\apis\types.ts
// 自定义错误类型
export class BilibiliError extends Error {
    biliCode;
    originalMessage;
    constructor(message, code) {
        super(`${message} (Code: ${code})`);
        this.name = 'BilibiliError';
        this.biliCode = code;
        this.originalMessage = message;
    }
}
// WebSocket操作码枚举
export var WSOperation;
(function (WSOperation) {
    WSOperation[WSOperation["HANDSHAKE"] = 7] = "HANDSHAKE";
    WSOperation[WSOperation["HANDSHAKE_REPLY"] = 8] = "HANDSHAKE_REPLY";
    WSOperation[WSOperation["HEARTBEAT"] = 2] = "HEARTBEAT";
    WSOperation[WSOperation["HEARTBEAT_REPLY"] = 3] = "HEARTBEAT_REPLY";
    WSOperation[WSOperation["SEND_MSG"] = 5] = "SEND_MSG";
    WSOperation[WSOperation["SEND_MSG_REPLY"] = 6] = "SEND_MSG_REPLY";
    WSOperation[WSOperation["DISCONNECT_REPLY"] = 9] = "DISCONNECT_REPLY";
})(WSOperation || (WSOperation = {}));
