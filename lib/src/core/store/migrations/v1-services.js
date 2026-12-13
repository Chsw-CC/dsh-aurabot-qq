import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { entries } from "./v1-files.js";
import { DEFAULTS } from "../../config/shape/defaults.js";
import { normalizePools } from "../../config/state/key-pool.js";
function serviceUrl(value) {
    if (!URL.canParse(value))
        return false;
    const url = new URL(value);
    return (['https:', 'http:'].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        ![...url.searchParams.keys()].some((k) => /^(?:api[-_]?key|key|token|access_token|password|cookie|secret)$/i.test(k)));
}
export function serviceSettings(cfg) {
    const out = [];
    const pools = normalizePools(cfg.voice?.keyPools);
    function add(name, area, section, fields, provider) {
        const src = section ? cfg[area]?.[section] : cfg[area];
        const defaults = section ? DEFAULTS[area][section] : DEFAULTS[area];
        const values = {};
        for (const key of fields.split(' ')) {
            const val = src?.[key];
            if (typeof val === typeof defaults[key] &&
                ['string', 'number', 'boolean'].includes(typeof val))
                values[key] = val;
        }
        for (const k of ['apiKey', 'key', 'fishApiKey', 'baseUrl', 'url', 'provider']) {
            if (fields.split(' ').includes(k) && !(k in values))
                values[k] = defaults[k];
        }
        if (section === 'asrApi') {
            if (!['siliconflow', 'openai', 'custom'].includes(src?.provider)) {
                if (!values.baseUrl && !values.apiKey)
                    return;
                values.provider = values.baseUrl ? 'custom' : '';
            }
            values.prefer = src?.prefer === 'cloud' ? 'cloud' : 'platform';
        }
        for (const key of ['baseUrl', 'url', 'urlTemplate'])
            if (values[key] && !serviceUrl(values[key]))
                return;
        const engine = area === 'voice' && (provider || section) === cfg.voice?.engine ? cfg.voice.engine : undefined;
        if (section === 'http') {
            if (!values.urlTemplate ||
                /["'](?:cookie|password|api[-_]?key|access_token|authorization)["']\s*:/i.test(values.body || ''))
                return;
            const headers = [];
            for (const line of (values.headers || '').split(/\r?\n/)) {
                if (/^content-type:\s*[\w/;+ .-]+$/i.test(line))
                    headers.push(line);
                const match = /^(authorization:\s*Bearer\s+|(?:xi-api-key|x-api-key|api-key):\s*)(\S+)$/i.exec(line);
                if (!match)
                    continue;
                if (match[2] !== '{apiKey}') {
                    if (pools.http?.accounts.length || !URL.canParse(values.urlTemplate))
                        continue;
                    pools.http = {
                        strategy: 'ordered',
                        accounts: [
                            {
                                id: 'v1',
                                name: 'V1',
                                origin: new URL(values.urlTemplate).origin,
                                apiKey: match[2],
                            },
                        ],
                    };
                }
                headers.push(match[1] + '{apiKey}');
            }
            values.headers = headers.join('\n');
        }
        if (area === 'imageGen' && !section && !src?.baseUrl)
            return;
        if (section === 'rerank' && !values.baseUrl && values.apiKey) {
            if (!cfg.memory?.vector?.baseUrl)
                return;
            values.baseUrl = cfg.memory.vector.baseUrl;
        }
        const accounts = provider && pools[provider];
        if (!accounts?.accounts.some((a) => a.apiKey) &&
            !engine &&
            !Object.keys(values).some((k) => values[k] !== defaults[k] && values[k] !== ''))
            return;
        out.push({
            name,
            area,
            section,
            values,
            provider,
            pool: accounts?.accounts.length ? accounts : undefined,
            engine,
        });
    }
    add('Fish Audio', 'voice', '', 'fishApiKey fishReferenceId', 'fish-free');
    add('火山语音', 'voice', 'volcano', 'apiKey resourceId voiceType speedRatio', 'volcano');
    add('Breeze', 'voice', 'breeze', 'mode url key voiceId model languageCode instructions outputFormat guidanceScale timeoutMs', 'breeze');
    add('MiniMax 语音', 'voice', 'minimax', 'apiKey baseUrl voiceId model emotion speed pitch', 'minimax');
    add('CosyVoice', 'voice', 'cosyvoice', 'url mode spkId instruct sampleRate');
    add('GPT-SoVITS', 'voice', 'gptsovits', 'url refAudio promptText promptLang textLang');
    add('HTTP 语音', 'voice', 'http', 'urlTemplate method headers body sampleRate fallback', 'http');
    add('语音识别', 'voice', 'asrApi', 'provider baseUrl model apiKey language');
    add('翻唱环境', 'song', '', 'root voice pitch autoPitch selfVoice separatorModel maxVoiceSec clipStart vocalVolume instVolume pypiMirror');
    add('生图', 'imageGen', '', 'baseUrl provider apiKey model');
    add('MiniMax 生图', 'imageGen', 'minimax', 'apiKey baseUrl model n area enhance');
    add('MiniMax 视频', 'video', 'minimax', 'apiKey baseUrl model resolution duration ratio pollMs');
    add('向量服务', 'memory', 'vector', 'provider baseUrl model apiKey dimensions');
    add('重排服务', 'memory', 'rerank', 'baseUrl model apiKey');
    if (Array.isArray(cfg.imageGen?.fallbacks)) {
        const fallbacks = cfg.imageGen.fallbacks
            .filter((r) => typeof r?.id === 'string' &&
            r.id &&
            typeof r.baseUrl === 'string' &&
            serviceUrl(r.baseUrl))
            .map(({ id, provider, baseUrl, apiKey, model }) => ({ id, provider, baseUrl, apiKey, model }));
        if (fallbacks.length)
            out.push({ name: '生图备用服务', area: 'imageGen', section: '', values: { fallbacks } });
    }
    return out;
}
export function applyServices(config, services) {
    const cfg = structuredClone(config);
    let added = 0;
    for (const { area, section, values, provider, pool, engine } of services) {
        const target = section ? cfg[area][section] : cfg[area];
        const defaults = section ? DEFAULTS[area][section] : DEFAULTS[area];
        const existing = provider && cfg.voice.keyPools?.[provider];
        if (section === 'rerank' &&
            !values.apiKey &&
            values.baseUrl &&
            cfg.memory.vector.apiKey &&
            values.baseUrl !== cfg.memory.vector.baseUrl)
            continue;
        if (section === 'vector' &&
            values.apiKey &&
            cfg.memory.rerank.baseUrl &&
            !cfg.memory.rerank.apiKey &&
            cfg.memory.rerank.baseUrl !== values.baseUrl)
            continue;
        if (existing?.accounts.length || (section === 'asrApi' && target.modelscopeToken))
            continue;
        if (Object.keys(values).some((k) => JSON.stringify(target[k]) !== JSON.stringify(defaults[k]) &&
            JSON.stringify(target[k]) !== JSON.stringify(values[k])))
            continue;
        const changeEngine = engine && cfg.voice.engine === DEFAULTS.voice.engine && engine !== cfg.voice.engine;
        if (!changeEngine &&
            !pool &&
            Object.keys(values).every((k) => JSON.stringify(target[k]) === JSON.stringify(values[k])))
            continue;
        Object.assign(target, values);
        if (provider && pool)
            (cfg.voice.keyPools ||= {})[provider] = pool;
        if (changeEngine)
            cfg.voice.engine = engine;
        added++;
    }
    return { cfg, added };
}
const templates = {
    tts: '9fd437c45f8dcb5eb99cbc31848aa71b5878aa2105ecb06e44bc0a3e0bc9c90d',
    song: 'a9c39f4c1f67a8cf256ceb758ba4614bc2fb186bb0bae25f80a3d34acacd603f',
    image: '099b259577395c493d2183ae7a6591973c1a4b17e8b5abaee1f9d1501c57e30a',
    video: '040428b17029253758acd49fd8e78a2626087e8eeacbf35222a9c749ba94043c',
    asr: '0fbb83f3352089bb486ffb178e1881beea9706a3b81fd895b8acdffb13adde65',
};
export function customScripts(root, cfg) {
    const dir = join(root, 'local');
    const files = entries(dir);
    const scripts = [];
    for (const [slot, hash] of Object.entries(templates)) {
        const file = (slot === 'song' ? 'song-convert' : slot) + '.mjs';
        const match = files.find((f) => f.isFile() && f.name.toLowerCase() === file);
        if (!match)
            continue;
        const source = readFileSync(join(dir, match.name), 'utf8');
        if (!source.trim() ||
            createHash('sha256').update(source.replace(/\r\n/g, '\n')).digest('hex') === hash)
            continue;
        scripts.push({ slot, file, source, enabled: cfg.local?.[slot] === true });
    }
    return scripts;
}
