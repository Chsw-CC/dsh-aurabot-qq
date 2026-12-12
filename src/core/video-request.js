import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const MP4_DATA_URL = 'data:video/mp4;base64,'
// 线路可能有 64 MiB 的请求体上限。给网关转发时增加的字段留出余量。
export const MAX_VIDEO_REQUEST_BYTES = 60 * 1024 * 1024

function requestJson(model, prompt, url) {
  return JSON.stringify({
    model,
    messages: [{ role: 'user', content: [
      { type: 'video_url', video_url: { url } },
      { type: 'text', text: prompt || '请根据视频画面用中文描述场景、人物、动作和画面里的文字。' },
    ] }],
    max_tokens: 2000,
  })
}

async function compressMp4(source, { ffmpeg, durationSec, byteBudget, signal }) {
  if (!ffmpeg || !Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error('整段视频超过请求体上限。压缩需要 ffmpeg 和有效的视频时长')
  }
  const deadline = AbortSignal.timeout(120_000)
  const encodingSignal = signal ? AbortSignal.any([signal, deadline]) : deadline
  const dir = await mkdtemp(join(tmpdir(), 'aurabot-video-compress-'))
  const output = join(dir, 'compressed.mp4')
  try {
    // 预算由全片时长换算。保留音轨并给 MP4 封装预留空间。
    let totalKbps = Math.min(12_000, Math.floor(byteBudget * 8 * 0.88 / (durationSec * 1000)))
    for (let attempt = 0; attempt < 2 && totalKbps >= 16; attempt++) {
      const audioKbps = Math.min(64, Math.max(8, Math.floor(totalKbps / 4)))
      const videoKbps = totalKbps - audioKbps
      const longSide = videoKbps < 256 ? 640 : 1280
      const scale = `scale=w='min(iw,${longSide})':h='min(ih,${longSide})':force_original_aspect_ratio=decrease:force_divisible_by=2`
      try {
        await exec(ffmpeg, [
          '-hide_banner', '-loglevel', 'error', '-nostdin', '-xerror', '-protocol_whitelist', 'file', '-i', source,
          '-map', '0:v:0', '-map', '0:a:0?', '-vf', scale, '-c:v', 'libx264', '-preset', 'veryfast',
          '-pix_fmt', 'yuv420p', '-b:v', `${videoKbps}k`, '-maxrate', `${videoKbps}k`, '-bufsize', `${videoKbps * 2}k`,
          '-c:a', 'aac', '-b:a', `${audioKbps}k`, '-movflags', '+faststart', '-y', output,
        ], { windowsHide: true, signal: encodingSignal })
      } catch {
        if (signal?.aborted) signal.throwIfAborted()
        throw new Error(deadline.aborted ? '压缩整段视频超时' : 'ffmpeg 压缩整段视频失败')
      }
      const { size } = await stat(output)
      if (size > 0 && size <= byteBudget) return await readFile(output, { signal })
      if (!size) break
      totalKbps = Math.floor(totalKbps * byteBudget / size * 0.9)
    }
    throw new Error('无法将整段视频压缩到请求体上限以内')
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {})
  }
}

export async function videoRequestBody({ model, prompt, sourceUrl, localPath, ffmpeg, durationSec, signal, maxBytes = MAX_VIDEO_REQUEST_BYTES }) {
  signal?.throwIfAborted()
  let url = sourceUrl
  if (localPath) {
    const media = await stat(localPath)
    if (!media.isFile() || media.size <= 0) throw new Error('整段视频请求需要有效的本地视频文件')
    // Base64 不需要 JSON 转义，每 3 字节占 4 个字符，剩余空间按 UTF-8 字节数计算。
    const overhead = Buffer.byteLength(requestJson(model, prompt, MP4_DATA_URL))
    const byteBudget = Math.floor((maxBytes - overhead) / 4) * 3
    if (byteBudget <= 0) throw new Error('整段视频请求的提示词与模型字段超过请求体上限')
    let bytes = media.size <= byteBudget ? await readFile(localPath, { signal }) : null
    if (!bytes || bytes.length > byteBudget) {
      bytes = await compressMp4(localPath, { ffmpeg, durationSec, byteBudget, signal })
    }
    if (!bytes.length) throw new Error('整段视频请求需要有效的本地视频文件')
    url = MP4_DATA_URL + bytes.toString('base64')
  }
  if (!url) throw new Error('整段视频请求需要视频文件或直链')
  const body = requestJson(model, prompt, url)
  if (Buffer.byteLength(body) > maxBytes) throw new Error('整段视频超过请求体上限')
  return body
}
