const DEFAULT_BASE = 'https://api.sgroup.qq.com';
export class QQOpenApi {
    options;
    constructor(options) {
        this.options = options;
    }
    async request(method, path, body) {
        const fetchImpl = this.options.fetchImpl ?? fetch;
        const token = await this.options.token();
        const url = (this.options.baseUrl ?? DEFAULT_BASE).replace(/\/+$/, '') + path;
        const response = await fetchImpl(url, {
            method,
            headers: {
                authorization: `QQBot ${token}`,
                'content-type': 'application/json',
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (response.status === 204)
            return {};
        const text = await response.text();
        let parsed = {};
        if (text) {
            try {
                parsed = JSON.parse(text);
            }
            catch {
                parsed = { raw: text.slice(0, 500) };
            }
        }
        if (!response.ok) {
            const detail = JSON.stringify(parsed).slice(0, 300);
            this.options.log?.(`QQ API ${method} ${path} 失败：HTTP ${response.status} ${detail}`);
            throw new Error(`QQ API ${method} ${path} 失败：HTTP ${response.status} ${detail}`);
        }
        return parsed;
    }
}
