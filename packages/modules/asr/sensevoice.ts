export const communityHosts = {
  modelscope: 'https://studio-iic-sensevoice.api-inference.modelscope.net',
  huggingface: 'https://funaudiollm-sensevoice.hf.space/gradio_api',
}

type Service = keyof typeof communityHosts

async function recognize(
  host: Service,
  token: string,
  audio: Blob,
  language: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
) {
  const request = async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (host === 'modelscope' && token) headers.set('Authorization', 'Bearer ' + token)
    const res = await fetchImpl(communityHosts[host] + path, {
      ...init,
      headers,
      redirect: 'error',
      signal,
    })
    if (!res.ok) throw Error(host + ' HTTP ' + res.status)
    return res
  }
  const upload = new FormData()
  upload.append('files', audio, 'voice.wav')
  const paths = await (await request('/upload', { method: 'POST', body: upload })).json()
  if (!Array.isArray(paths) || typeof paths[0] !== 'string' || !paths[0])
    throw Error(host + ' 未返回音频文件')
  const file = { path: paths[0], orig_name: 'voice.wav', meta: { _type: 'gradio.FileData' } }
  const job = await (
    await request('/call/model_inference', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: [file, language || 'auto'] }),
    })
  ).json()
  if (
    !job ||
    typeof job !== 'object' ||
    !('event_id' in job) ||
    typeof job.event_id !== 'string' ||
    !job.event_id
  )
    throw Error(host + ' 未返回任务编号')
  const events = await (
    await request('/call/model_inference/' + encodeURIComponent(job.event_id))
  ).text()
  for (const block of events.replaceAll('\r\n', '\n').split('\n\n')) {
    const lines = block.split('\n')
    if (lines.includes('event: error')) throw Error(host + ' 转写失败或公共队列繁忙')
    if (!lines.includes('event: complete')) continue
    const result = JSON.parse(
      lines
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5))
        .join('\n'),
    )
    if (!Array.isArray(result) || typeof result[0] !== 'string') break
    return result[0].trim()
  }
  throw Error(host + ' 未返回转写结果')
}

export async function communityTranscription(
  bytes: Buffer,
  settings: { provider: string; apiKey: string; language: string },
  fetchImpl: typeof fetch,
  signal: AbortSignal,
  log,
) {
  const audio = new Blob([new Uint8Array(bytes)], { type: 'audio/wav' })
  if (settings.provider === 'modelscope' && settings.apiKey) {
    try {
      return await recognize(
        'modelscope',
        settings.apiKey,
        audio,
        settings.language,
        fetchImpl,
        AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      )
    } catch (error) {
      signal.throwIfAborted()
      log?.debug?.('魔搭语音识别未完成，改用 Hugging Face', error.message)
    }
  }
  return recognize('huggingface', '', audio, settings.language, fetchImpl, signal)
}
