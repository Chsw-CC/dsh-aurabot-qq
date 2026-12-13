export class SatoriHttpError extends Error {
    status;
    constructor(status, route, detail) {
        super('Satori ' + route + ' 失败：HTTP ' + status + ' ' + detail.slice(0, 200));
        this.status = status;
    }
}
const OP_EVENT = 0;
const OP_PING = 1;
const OP_PONG = 2;
const OP_IDENTIFY = 3;
const OP_READY = 4;
export function satoriEndpoints(endpoint) {
    const url = new URL(String(endpoint || '').trim());
    if (!['ws:', 'wss:', 'http:', 'https:'].includes(url.protocol) || url.username || url.password)
        throw Error('请输入 HTTP 或 WebSocket 服务地址');
    const secure = url.protocol === 'wss:' || url.protocol === 'https:';
    const path = url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '');
    return {
        http: `${secure ? 'https' : 'http'}://${url.host}${path}`,
        ws: `${secure ? 'wss' : 'ws'}://${url.host}${path}/v1/events`,
    };
}
export class SatoriClient {
    options;
    endpoints;
    socket = null;
    closed = false;
    attempt = 0;
    pingTimer = null;
    reconnectTimer = null;
    lastSn;
    lastPongAt = 0;
    logins = [];
    login;
    cancelHandshake;
    WebSocketImpl;
    constructor(options) {
        this.options = options;
        this.endpoints = satoriEndpoints(options.endpoint);
        this.WebSocketImpl = options.webSocketImpl ?? WebSocket;
    }
    get connected() {
        return (Boolean(this.socket) &&
            this.socket?.readyState === this.WebSocketImpl.OPEN &&
            this.logins.length > 0);
    }
    async connect() {
        if (this.socket)
            throw new Error('Satori 客户端已经在连接中，先 close() 再重连');
        this.closed = false;
        return this.open();
    }
    close() {
        this.cancelHandshake?.();
        this.closed = true;
        this.clearTimers();
        const socket = this.socket;
        this.socket = null;
        this.logins = [];
        if (socket) {
            socket.onclose = null;
            socket.onopen = null;
            socket.onerror = () => { };
            socket.onmessage = null;
            try {
                socket.close(1000, 'client closed');
            }
            catch { }
        }
    }
    bindLogin(login) {
        this.login = login;
    }
    async call(route, params = {}) {
        const headers = { 'content-type': 'application/json' };
        if (this.options.token)
            headers.authorization = `Bearer ${this.options.token}`;
        const login = this.login ?? (this.logins.length === 1 ? this.logins[0] : undefined);
        const platform = login?.platform || this.options.platform;
        const selfId = login?.user?.id || this.options.selfId;
        if (platform)
            headers['satori-platform'] = platform;
        if (selfId)
            headers['satori-user-id'] = selfId;
        const response = await fetch(`${this.endpoints.http}/v1/${route}`, {
            method: 'POST',
            headers,
            body: JSON.stringify(params ?? {}),
        });
        const text = await response.text();
        if (!response.ok)
            throw new SatoriHttpError(response.status, route, text);
        let body = {};
        try {
            body = text ? JSON.parse(text) : {};
        }
        catch {
            throw new Error(`Satori ${route} 返回的不是 JSON：${text.slice(0, 200)}`);
        }
        if (body?.error)
            throw new Error(`Satori ${route} 报错：${body.error.code ?? ''} ${body.error.message ?? ''}`.trim());
        if (route.startsWith('internal/'))
            return body;
        if (route.endsWith('.list') && Array.isArray(body?.data))
            return body;
        return (body?.data ?? body);
    }
    open() {
        return new Promise((resolve, reject) => {
            let settled = false;
            const finish = (error, logins) => {
                if (settled)
                    return;
                settled = true;
                this.cancelHandshake = undefined;
                error ? reject(error) : resolve(logins ?? []);
            };
            const socket = new this.WebSocketImpl(this.endpoints.ws);
            this.socket = socket;
            this.cancelHandshake = () => finish(new Error('Satori 连接已关闭'));
            socket.onopen = () => {
                this.options.log.debug(`Satori 已连上 ${this.endpoints.ws}，发送 IDENTIFY`);
                const identify = {
                    op: OP_IDENTIFY,
                    body: { token: this.options.token },
                };
                if (this.lastSn !== undefined)
                    identify.body.sn = this.lastSn;
                socket.send(JSON.stringify(identify));
            };
            socket.onmessage = (event) => {
                let packet;
                try {
                    packet = JSON.parse(String(event.data));
                }
                catch {
                    return;
                }
                if (packet.op === OP_READY) {
                    this.logins = Array.isArray(packet.body?.logins) ? packet.body.logins : [];
                    this.attempt = 0;
                    this.startHeartbeat();
                    this.options.log.info(`Satori READY：${this.logins.map((login) => login.user?.id ?? '?').join(', ') || '无登录'}`);
                    this.options.onReady?.(this.logins);
                    finish(null, this.logins);
                    return;
                }
                if (packet.op === OP_PONG) {
                    this.lastPongAt = Date.now();
                    return;
                }
                if (packet.op !== OP_EVENT)
                    return;
                const payload = packet.body;
                if (payload && typeof payload.sn === 'number')
                    this.lastSn = payload.sn;
                try {
                    this.options.onEvent?.(payload);
                }
                catch (error) {
                    this.options.log.warn('Satori 事件处理出错：', String(error?.message ?? error));
                }
            };
            socket.onerror = () => {
                finish(new Error('Satori WebSocket 出错（详情见 close 事件）'));
            };
            socket.onclose = (event) => {
                this.clearTimers();
                this.socket = null;
                this.logins = [];
                const reason = `code=${event.code} ${event.reason || ''}`.trim();
                finish(new Error(`Satori 连接关闭：${reason || '未知原因'}`));
                if (this.closed)
                    return;
                this.options.onDown?.(reason);
                this.scheduleReconnect();
            };
        });
    }
    startHeartbeat() {
        this.clearTimers();
        const interval = Math.max(3000, Number(this.options.heartbeatMs) || 10_000);
        this.lastPongAt = Date.now();
        this.pingTimer = setInterval(() => {
            const socket = this.socket;
            if (!socket || socket.readyState !== this.WebSocketImpl.OPEN)
                return;
            if (Date.now() - this.lastPongAt > interval * 2.5) {
                this.options.log.warn('Satori 心跳超时，主动断开重连');
                try {
                    socket.close(4001, 'heartbeat timeout');
                }
                catch { }
                return;
            }
            try {
                socket.send(JSON.stringify({ op: OP_PING }));
            }
            catch { }
        }, interval);
        this.pingTimer.unref?.();
    }
    scheduleReconnect() {
        if (this.closed || this.reconnectTimer)
            return;
        const max = Math.max(1000, Number(this.options.maxBackoffMs) || 30_000);
        const base = Math.min(max, 1000 * 2 ** Math.min(this.attempt, 5));
        const delay = Math.round(base * (0.8 + Math.random() * 0.4));
        this.attempt++;
        this.options.log.warn(`Satori ${Math.round(delay / 1000)} 秒后重连（第 ${this.attempt} 次）`);
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            if (this.closed)
                return;
            this.socket = null;
            this.open().catch(() => { });
        }, delay);
        this.reconnectTimer.unref?.();
    }
    clearTimers() {
        if (this.pingTimer)
            clearInterval(this.pingTimer);
        if (this.reconnectTimer)
            clearTimeout(this.reconnectTimer);
        this.pingTimer = null;
        this.reconnectTimer = null;
    }
}
export async function discoverSatoriLogins(endpoint, token) {
    const quiet = () => { };
    const client = new SatoriClient({
        endpoint,
        token,
        log: { info: quiet, warn: quiet, error: quiet, debug: quiet },
    });
    const timeout = setTimeout(() => client.close(), 6000);
    try {
        return (await client.connect())
            .filter((login) => login.platform && login.user?.id)
            .map((login) => ({
            platform: login.platform,
            selfId: String(login.user.id),
            name: login.user.nick || login.user.name || '',
            online: login.status == null || login.status === 1,
        }));
    }
    finally {
        clearTimeout(timeout);
        client.close();
    }
}
