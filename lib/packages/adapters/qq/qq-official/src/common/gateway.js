export const QQ_OP = {
    DISPATCH: 0,
    HEARTBEAT: 1,
    IDENTIFY: 2,
    RESUME: 6,
    RECONNECT: 7,
    INVALID_SESSION: 9,
    HELLO: 10,
    HEARTBEAT_ACK: 11,
};
export class QQGateway {
    options;
    socket = null;
    seq = null;
    sessionId = '';
    heartbeatTimer = null;
    retries = 0;
    closed = false;
    handshakeTimer;
    reconnectTimer;
    readyResolve = null;
    readyReject = null;
    constructor(options) {
        this.options = options;
    }
    connect() {
        return new Promise((resolve, reject) => {
            this.readyResolve = resolve;
            this.readyReject = reject;
            const timeoutMs = this.options.readyTimeoutMs ?? 20_000;
            this.handshakeTimer = setTimeout(() => {
                this.rejectReady(new Error(`QQ 网关 ${timeoutMs}ms 内没有收到 READY`));
            }, timeoutMs);
            this.handshakeTimer.unref?.();
            this.open();
        });
    }
    close() {
        this.closed = true;
        clearTimeout(this.reconnectTimer);
        this.stopHeartbeat();
        try {
            this.socket?.close();
        }
        catch { }
        this.socket = null;
        this.rejectReady(new Error('QQ 网关已关闭'));
    }
    open() {
        const factory = this.options.socketFactory ?? ((url) => new WebSocket(url));
        let socket;
        try {
            socket = factory(this.options.url);
        }
        catch (error) {
            this.rejectReady(asError(error));
            return;
        }
        this.socket = socket;
        socket.addEventListener('message', (event) => {
            if (this.socket === socket && !this.closed)
                this.onMessage(event);
        });
        socket.addEventListener('close', () => {
            if (this.socket === socket)
                this.scheduleReconnect('连接断开');
        });
        socket.addEventListener('error', (event) => {
            this.options.log?.(`QQ 网关出错：${describeError(event)}`);
        });
    }
    onMessage(event) {
        let payload;
        try {
            payload = JSON.parse(String(event?.data ?? ''));
        }
        catch {
            this.options.log?.('QQ 网关收到非 JSON 数据，已忽略');
            return;
        }
        if (typeof payload?.op !== 'number')
            return;
        if (typeof payload.s === 'number')
            this.seq = payload.s;
        switch (payload.op) {
            case QQ_OP.HELLO:
                this.startHeartbeat(Number(payload.d?.heartbeat_interval) || 30_000);
                void this.identify();
                return;
            case QQ_OP.HEARTBEAT_ACK:
                return;
            case QQ_OP.HEARTBEAT:
                this.sendHeartbeat();
                return;
            case QQ_OP.RECONNECT:
                this.scheduleReconnect('服务端要求重连');
                return;
            case QQ_OP.INVALID_SESSION:
                this.sessionId = '';
                this.seq = null;
                this.scheduleReconnect('会话失效，重新鉴权');
                return;
            case QQ_OP.DISPATCH:
                this.dispatch(payload);
                return;
            default:
                return;
        }
    }
    dispatch(payload) {
        const type = String(payload.t ?? '');
        const data = (payload.d ?? {});
        if (type === 'READY') {
            this.sessionId = String(data.session_id ?? '');
        }
        if (type === 'READY' || type === 'RESUMED') {
            clearTimeout(this.handshakeTimer);
            this.retries = 0;
            this.readyResolve?.();
            this.readyResolve = null;
            this.readyReject = null;
        }
        this.options.onDispatch(type, data, payload.s ?? undefined);
    }
    async identify() {
        const socket = this.socket;
        if (!socket)
            return;
        let token;
        try {
            token = await this.options.token();
        }
        catch (error) {
            this.rejectReady(asError(error));
            return;
        }
        if (socket !== this.socket || this.closed)
            return;
        if (this.sessionId && this.seq !== null) {
            socket.send(JSON.stringify({
                op: QQ_OP.RESUME,
                d: { token: `QQBot ${token}`, session_id: this.sessionId, seq: this.seq },
            }));
            return;
        }
        socket.send(JSON.stringify({
            op: QQ_OP.IDENTIFY,
            d: {
                token: `QQBot ${token}`,
                intents: this.options.intents,
                shard: [0, 1],
                properties: { $os: process.platform, $browser: 'aurabot', $device: 'aurabot' },
            },
        }));
    }
    startHeartbeat(intervalMs) {
        this.stopHeartbeat();
        const interval = Math.max(5_000, intervalMs);
        this.heartbeatTimer = setInterval(() => this.sendHeartbeat(), interval);
        this.heartbeatTimer.unref?.();
    }
    stopHeartbeat() {
        if (!this.heartbeatTimer)
            return;
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
    }
    sendHeartbeat() {
        try {
            this.socket?.send(JSON.stringify({ op: QQ_OP.HEARTBEAT, d: this.seq }));
        }
        catch { }
    }
    scheduleReconnect(reason) {
        if (this.closed)
            return;
        this.options.onDown?.(reason);
        const max = this.options.maxRetries ?? 3;
        const socket = this.socket;
        this.socket = null;
        this.stopHeartbeat();
        try {
            socket?.close();
        }
        catch { }
        if (this.retries >= max) {
            this.rejectReady(new Error(`QQ 网关重连 ${max} 次仍失败：${reason}`));
            return;
        }
        this.retries += 1;
        const delay = Math.min(30_000, 1_000 * 2 ** (this.retries - 1));
        this.options.log?.(`QQ 网关${reason}，${delay}ms 后第 ${this.retries} 次重连`);
        this.reconnectTimer = setTimeout(() => {
            if (!this.closed)
                this.open();
        }, delay);
        this.reconnectTimer.unref?.();
    }
    rejectReady(error) {
        clearTimeout(this.handshakeTimer);
        this.readyReject?.(error);
        this.readyReject = null;
        this.readyResolve = null;
    }
}
function asError(value) {
    return value instanceof Error ? value : new Error(String(value));
}
function describeError(event) {
    const message = event?.message;
    return message ? String(message) : '未知错误';
}
