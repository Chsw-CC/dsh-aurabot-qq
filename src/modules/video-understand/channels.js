import { describeFrames } from '../../bili/vision.js'

const CONTENT_FILTER_RE = /content[_-]?filter|content[_-]?policy|sensitive\s+content|moderation(?![_-]?id)|policy\s+violation|审核|敏感|违规|内容风险/
const BAD_REQUEST_RE = /(param(eter)?|field|argument)s?\s+(is\s+)?(missing|invalid)|_id\s+missing\b|invalid\s+request|bad\s+request|bad_request/i

export function classifyError(e) {
  const msg = String(e && e.message || e || '')
  if (e && e.__classified) return e
  let kind = 'unknown'
  let retryable = false
  if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) {
    kind = 'timeout'
    retryable = true
  } else if (CONTENT_FILTER_RE.test(msg.toLowerCase())) {
    kind = 'content-filter'
  } else if (BAD_REQUEST_RE.test(msg)) {
    kind = 'bad-request'
  } else if (e && e.status) {
    const s = e.status
    if (s === 401 || s === 403) kind = 'auth'
    else if (s === 404) kind = 'notfound'
    else if (s === 429) { kind = 'rate-limit'; retryable = true }
    else if (s >= 500) { kind = 'server'; retryable = true }
    else kind = 'bad-request'
  } else if (/fetch failed|network|ECONN|ENOTFOUND|EAI_AGAIN|socket/i.test(msg)) {
    kind = 'network'
    retryable = true
  }
  try {
    e.kind = kind
    e.retryable = retryable
    e.__classified = true
  } catch {}
  return e
}

export async function describeVisualDsh({ dsh, cfg, info, frames, prompt, maxTokens }) {
  const text = await describeFrames(dsh, {
    info: { title: info.title || '', author: info.author || '', duration: info.durationSec },
    frames, cfg, prompt, maxTokens,
  })
  return { text }
}

// WAV 为 ffmpeg 产出的 16 kHz 单声道 PCM16；识别模型由 DSH 语音输入配置选择。
export async function transcribeDsh({ dsh, wav, timeoutMs = 120000 }) {
  const stt = dsh.get('speechToText')
  if (!stt || typeof stt.resolve !== 'function' || typeof stt.transcribe !== 'function') {
    throw classifyError(new Error('DSH 没开启语音输入（设置 → 插件 → 语音输入）'))
  }
  const snap = stt.snapshot?.()
  const pid = snap?.selection?.providerId
  const prov = snap?.providers?.find((p) => p.id === pid)
  if (prov && prov.preparation && !['ready', 'standby'].includes(prov.preparation.phase)) {
    try { stt.prepare(pid) } catch {}
    throw classifyError(new Error(`语音识别模型还在准备（${prov.preparation.phase}）`))
  }
  const spec = stt.resolve({ audio: new Uint8Array(wav) })
  const r = await stt.transcribe(spec, AbortSignal.timeout(timeoutMs))
  const text = typeof r === 'string' ? r : r?.text || r?.transcript
  return { text: String(text || '').trim(), providerId: pid }
}
