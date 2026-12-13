import { readFileSync } from 'node:fs'

const API = 'http://127.0.0.1:8000/asr'

export default async function asr({ file }) {
  const form = new FormData()
  form.append('file', new Blob([readFileSync(file)], { type: 'audio/wav' }), 'voice.wav')
  const r = await fetch(API, { method: 'POST', body: form, signal: AbortSignal.timeout(60000) })
  if (!r.ok) throw new Error(`识别服务返回 ${r.status}`)
  const j = await r.json()
  return String(j.text || '').trim()
}
