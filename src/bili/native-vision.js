// 下载 B 站视频流后交给 video-understand 的原生视频路线。
// 没启用、超过时长/体积上限或任一步失败时返回空串，由调用方抽帧兜底。
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const NATIVE_SEE_PROMPT = '把你在视频里看到的东西如实记下来：场景、人物、物体、动作、画面里的文字 / 字幕条 / 贴纸。不要猜剧情，不要编造没出现的内容，不要发表感想。用 3~6 句中文写。'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const MAX_BYTES = 60 * 1024 * 1024

/** 本地临时文件只在一次调用内存在。视频理解模块检查当前 DSH 线路和时长。 */
export async function nativeVideoDigest({ info, url, referer = 'https://www.bilibili.com/', ffmpeg, log, useVideoUnderstand, spawnImpl = spawn, maxBytes }) {
  if (!url || !ffmpeg) return ''
  let dir = ''
  try {
    const vu = typeof useVideoUnderstand === 'function' ? useVideoUnderstand() : null
    if (typeof vu?.understand !== 'function' || !await vu.canWatchNative?.(info?.duration)) return ''
    dir = mkdtempSync(join(tmpdir(), 'aurabot-bili-'))
    const file = join(dir, 'video.mp4')
    const downloadLimit = maxBytes ?? vu.nativeDownloadLimit?.() ?? MAX_BYTES
    await downloadRemux({ ffmpeg, url, dest: file, referer, spawnImpl, maxBytes: downloadLimit })
    const size = statSync(file).size
    if (size <= 1024 || size > downloadLimit) return ''
    const result = await vu.understand({ path: file }, {
      native: true, visual: false, preferSubtitle: false, preferAsr: false, prompt: NATIVE_SEE_PROMPT,
    })
    const transcript = result?.transcript
    return transcript?.source === 'native' ? String(transcript.text || '').trim() : ''
  } catch (error) {
    log?.debug?.('原生视频理解失败，退回抽帧：', error?.message)
    return ''
  } finally {
    if (dir) { try { rmSync(dir, { recursive: true, force: true }) } catch {} }
  }
}

function downloadRemux({ ffmpeg, url, dest, referer, spawnImpl, maxBytes, timeoutMs = 120_000 }) {
  return new Promise((resolve, reject) => {
    let done = false
    let timer = null
    let sizeTimer = null
    let proc
    const finish = (error) => {
      if (done) return
      done = true
      clearTimeout(timer)
      clearInterval(sizeTimer)
      if (error) reject(error)
      else resolve()
    }
    const stop = (message) => {
      try { proc?.kill() } catch {}
      finish(new Error(message))
    }
    const args = [
      '-hide_banner', '-loglevel', 'error', '-nostdin',
      '-headers', `Referer: ${referer}\r\nUser-Agent: ${UA}\r\n`,
      '-rw_timeout', String(timeoutMs * 1000), '-protocol_whitelist', 'http,https,tcp,tls,crypto',
      '-i', url, '-map', '0:v:0', '-map', '0:a?', '-c', 'copy', '-movflags', '+faststart', '-y', dest,
    ]
    try { proc = spawnImpl(ffmpeg, args, { windowsHide: true }) } catch (error) { finish(error); return }
    timer = setTimeout(() => stop('视频下载超时'), timeoutMs)
    sizeTimer = setInterval(() => {
      try { if (statSync(dest).size > maxBytes) stop('视频超过体积上限') } catch {}
    }, 500)
    proc.stderr?.on('data', () => {})
    proc.on('error', finish)
    proc.on('close', (code) => finish(code === 0 ? null : new Error(`ffmpeg 退出码 ${code}`)))
  })
}
