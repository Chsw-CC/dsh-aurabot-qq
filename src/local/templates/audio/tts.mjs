import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const API = 'http://127.0.0.1:9880/tts'
const REF_AUDIO = 'D:/voices/ref.wav'
const REF_TEXT = '参考音频里说的那句话'

export default async function tts({ text, outDir, log }) {
  const params = new URLSearchParams({
    text,
    text_lang: 'zh',
    ref_audio_path: REF_AUDIO,
    prompt_text: REF_TEXT,
    prompt_lang: 'zh',
    media_type: 'wav',
  })
  const r = await fetch(`${API}?${params}`, { signal: AbortSignal.timeout(60000) })
  if (!r.ok) throw new Error(`TTS 服务返回 ${r.status}：${(await r.text()).slice(0, 200)}`)
  const file = join(outDir, `tts-${Date.now()}.wav`)
  writeFileSync(file, Buffer.from(await r.arrayBuffer()))
  log.info(`本地 TTS 念好了：${text.slice(0, 20)}`)
  return file
}
