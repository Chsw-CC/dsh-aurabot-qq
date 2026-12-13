import { providerFetch } from "../../../src/core/llm/usage/proxy.js";
import { communityTranscription, communityHosts } from "./sensevoice.js";
export const ASR_PRESETS = {
    siliconflow: {
        name: '硅基流动',
        baseUrl: 'https://api.siliconflow.cn/v1',
        model: 'FunAudioLLM/SenseVoiceSmall',
        hint: 'FunAudioLLM/SenseVoiceSmall，中文短语音便宜；实测一次约 14 秒',
    },
    openai: {
        name: 'OpenAI',
        baseUrl: 'https://api.openai.com/v1',
        model: 'whisper-1',
        hint: 'whisper-1；网络不通时可以填兼容网关的地址',
    },
};
const str = (v) => String(v ?? '').trim();
export function asrSettings(voice) {
    const c = voice?.asrApi;
    if (!c || typeof c !== 'object')
        return null;
    const provider = str(c.provider);
    if (!provider)
        return null;
    if (provider === 'modelscope' || provider === 'huggingface') {
        return {
            provider,
            baseUrl: communityHosts[provider],
            model: 'SenseVoiceSmall',
            apiKey: provider === 'modelscope' ? str(c.modelscopeToken) : '',
            language: str(c.language),
            prefer: c.prefer === 'cloud' ? 'cloud' : 'platform',
        };
    }
    const preset = ASR_PRESETS[provider] || null;
    if (!preset && provider !== 'custom')
        return null;
    const baseUrl = str(c.baseUrl || preset?.baseUrl)
        .replace(/\/+$/, '')
        .replace(/\/audio\/(?:speech|transcriptions)\/?$/i, '');
    const model = str(c.model || preset?.model);
    if (!baseUrl || !model)
        return null;
    try {
        const u = new URL(baseUrl);
        if (!['http:', 'https:'].includes(u.protocol))
            return null;
    }
    catch (error) {
        return null;
    }
    return {
        provider,
        baseUrl,
        model,
        apiKey: str(c.apiKey),
        language: str(c.language),
        prefer: c.prefer === 'cloud' ? 'cloud' : 'platform',
    };
}
export function asrConfigured(voice) {
    return Boolean(asrSettings(voice));
}
export async function transcribeAudio(buffer, voice, log, { fetchImpl = globalThis.fetch, timeoutMs = 60000, signal, } = {}) {
    const c = asrSettings(voice);
    if (!c)
        throw new Error('没配置云端识别');
    if (!buffer || !buffer.length)
        throw new Error('没有音频');
    const timeout = AbortSignal.timeout(timeoutMs);
    const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
    if (c.provider === 'modelscope' || c.provider === 'huggingface') {
        return communityTranscription(buffer, c, fetchImpl, deadline, log);
    }
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(buffer)], { type: 'audio/wav' }), 'voice.wav');
    form.append('model', c.model);
    if (c.language)
        form.append('language', c.language);
    const headers = {};
    if (c.apiKey)
        headers.Authorization = `Bearer ${c.apiKey}`;
    const started = Date.now();
    const r = await providerFetch({ module: '语音识别', model: c.model, provider: c.provider }, fetchImpl)(`${c.baseUrl}/audio/transcriptions`, {
        method: 'POST',
        headers,
        body: form,
        signal: deadline,
        redirect: 'error',
    });
    const raw = await r.text().catch(() => '');
    if (!r.ok)
        throw new Error(`HTTP ${r.status}${raw ? '：' + raw.slice(0, 160) : ''}`);
    let json = null;
    try {
        json = JSON.parse(raw);
    }
    catch (error) { }
    if (!json)
        throw new Error('识别服务返回的不是 JSON：' + raw.slice(0, 160));
    const text = str(json.text || json.transcript);
    log?.debug?.(`云端识别（${c.provider}）用时 ${Date.now() - started}ms，得到 ${text.length} 字`);
    return text;
}
