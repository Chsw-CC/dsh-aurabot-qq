const DEFAULT_ENDPOINT = 'https://bots.qq.com/app/getAppAccessToken';
export class AccessTokenProvider {
    options;
    cached = null;
    inflight = null;
    constructor(options) {
        this.options = options;
    }
    async get() {
        if (this.cached && this.cached.expiresAt > Date.now())
            return this.cached.token;
        if (!this.inflight) {
            this.inflight = this.fetchToken().finally(() => {
                this.inflight = null;
            });
        }
        return this.inflight;
    }
    invalidate() {
        this.cached = null;
    }
    async fetchToken() {
        const { appId, clientSecret } = this.options;
        if (!appId || !clientSecret)
            throw new Error('QQ 适配器要填 appId 和 clientSecret');
        const fetchImpl = this.options.fetchImpl ?? fetch;
        const response = await fetchImpl(this.options.endpoint ?? DEFAULT_ENDPOINT, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ appId, clientSecret }),
        });
        const text = await response.text();
        let body;
        try {
            body = JSON.parse(text);
        }
        catch {
            throw new Error(`换取 AccessToken 失败：HTTP ${response.status}，响应不是 JSON`);
        }
        if (!response.ok || !body.access_token) {
            const detail = body.message || body.code || text.slice(0, 200);
            throw new Error(`换取 AccessToken 失败：HTTP ${response.status} ${String(detail)}`);
        }
        const ttlMs = (Number(body.expires_in) || 7200) * 1000;
        const skew = this.options.skewMs ?? 60_000;
        this.cached = {
            token: body.access_token,
            expiresAt: Date.now() + Math.max(30_000, ttlMs - skew),
        };
        return body.access_token;
    }
}
