import { AsyncLocalStorage } from 'node:async_hooks';
import { moduleLabel, recordUsage } from "./usage.js";
const directDispatch = new AsyncLocalStorage();
async function* meter(stream, source) {
    let last;
    try {
        for await (const chunk of stream) {
            if (chunk?.type === 'usage' && chunk.usage)
                last = chunk.usage;
            yield chunk;
        }
    }
    finally {
        if (last)
            recordUsage({ ...source, usage: last });
    }
}
export function modelProxy(llm, source, observeChat) {
    return {
        stream: (params) => {
            observeChat?.(params);
            return meter(directDispatch.run(true, () => llm.stream(params)), source);
        },
    };
}
export function sessionStreamProxy(chatOfSession, parentOf, observeChat) {
    function owningChat(id) {
        const seen = new Set();
        while (id && !seen.has(id)) {
            seen.add(id);
            const chat = chatOfSession(id);
            if (chat)
                return chat;
            id = parentOf?.(id);
        }
    }
    return (options, next) => {
        let chat;
        if (!directDispatch.getStore()) {
            try {
                chat = chatOfSession(options.sessionId);
                if (chat && /^(private|group|channel):/.test(chat))
                    observeChat?.(options);
                if (!chat)
                    chat = owningChat(parentOf?.(options.sessionId));
            }
            catch { }
        }
        const upstream = next();
        return chat
            ? meter(upstream, {
                chat,
                module: moduleLabel(chat),
                provider: options.provider,
                model: options.model,
            })
            : upstream;
    };
}
export function providerFetch(source, transport = (...args) => globalThis.fetch(...args)) {
    return async (input, init) => {
        const response = await transport(input, init);
        let settled = false;
        function account(payload) {
            const u = payload?.usage ?? payload?.usageMetadata;
            if (settled || !u || typeof u !== 'object')
                return;
            const output = u.output_tokens ?? u.completion_tokens ?? u.candidatesTokenCount ?? 0;
            const input = u.input_tokens ??
                u.prompt_tokens ??
                u.promptTokenCount ??
                (Number.isSafeInteger(u.total_tokens) ? Math.max(0, u.total_tokens - output) : 0);
            const cached = u.input_tokens_details?.cached_tokens ??
                u.prompt_tokens_details?.cached_tokens ??
                u.cachedContentTokenCount ??
                0;
            if (input || output || cached) {
                recordUsage({
                    ...source,
                    usage: { inputTokens: input, outputTokens: output, cacheReadTokens: cached },
                });
                settled = true;
            }
        }
        return new Proxy(response, {
            get(target, key) {
                if (key === 'json')
                    return async () => {
                        const json = await target.json();
                        account(json);
                        return json;
                    };
                if (key === 'text')
                    return async () => {
                        const raw = await target.text();
                        if (raw.includes('"usage"') || raw.includes('"usageMetadata"')) {
                            try {
                                account(JSON.parse(raw));
                            }
                            catch { }
                        }
                        return raw;
                    };
                const value = Reflect.get(target, key, target);
                return typeof value === 'function' ? value.bind(target) : value;
            },
        });
    };
}
