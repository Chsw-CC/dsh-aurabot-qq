import { createHash } from 'node:crypto'
import {
  findFfmpeg,
  findSharp,
  shrinkImage,
  shrinkWithSharp,
} from '../../../../src/core/message/media/img.ts'
import { mimeOf } from '../../../../src/core/message/media/inspect.ts'

export function textOpportunity(text: string, interests: string[], memoryScore: number) {
  const interest = interests.find((term) => term && text.includes(term))
  if ((interest || memoryScore >= 0.7) && /[?？]|有没有|有人知道|求推荐|求助|谁知道/.test(text))
    return interest ? '有人询问你关心的「' + interest + '」' : '有人在问你有相关记忆的问题'
  if (interest && /我(?:画|做|试|发现|通关|刚)|分享|新作|心得/.test(text))
    return '群友正在分享你关心的「' + interest + '」'
  return ''
}

type Observation = { reason: string; observation: string }
const quietly = (reason: string): Observation => ({ reason, observation: '' })

function boundedObserver(inspect: (seen: Set<string>, read, describe) => Promise<Observation>) {
  const rooms = new Map<string, { attempts: number[]; seen: Set<string>; busy: boolean }>()
  let active = 0
  return async (scope: string, key: string, read, describe, now = Date.now()) => {
    let room = rooms.get(scope)
    if (!room) {
      if (rooms.size >= 256) {
        const oldest = [...rooms].find(([, value]) => !value.busy)
        if (oldest) rooms.delete(oldest[0])
      }
      room = { attempts: [], seen: new Set(), busy: false }
      rooms.set(scope, room)
    }
    if (key && room.seen.has(key)) return quietly('同一内容已观察')
    room.attempts = room.attempts.filter((at) => now - at < 3600_000)
    if (
      active >= 2 ||
      room.busy ||
      room.attempts.length >= 4 ||
      now - (room.attempts.at(-1) ?? -Infinity) < 60_000
    )
      return quietly('观察预算或间隔')
    room.attempts.push(now)
    room.busy = true
    active++
    const observation = inspect(room.seen, read, describe)
      .then((result) => {
        if (key) room.seen.add(key)
        while (room.seen.size > 128) room.seen.delete(room.seen.values().next().value)
        return result
      })
      .catch(() => quietly('观察暂不可用'))
      .finally(() => {
        room.busy = false
        active--
      })
    let timer: ReturnType<typeof setTimeout>
    try {
      return await Promise.race([
        observation,
        new Promise<Observation>((resolve) => {
          timer = setTimeout(() => resolve(quietly('观察超时')), 4000)
          timer.unref?.()
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }
}

function verdict(raw: unknown) {
  const result = String(raw || '').trim()
  const observation = result.startsWith('相关：') ? result.slice(3, 99).trim() : ''
  return { reason: observation ? '有具体话题可接' : '继续旁听', observation }
}

export function createTopicObserver() {
  return boundedObserver(async (_seen, read, describe) => verdict(await describe(read())))
}

export function createVisualObserver() {
  return boundedObserver(async (seen, read, describe) => {
    const buf = await read()
    if (!buf) return quietly('没有可读的图片')
    const digest = createHash('sha256').update(buf).digest('hex')
    if (seen.has(digest)) return quietly('图片内容已观察')
    let preview = await shrinkWithSharp(await findSharp(), buf, 448)
    if (!preview && buf.length > 160_000) {
      const ffmpeg = findFfmpeg()
      if (ffmpeg) preview = await shrinkImage(buf, 448, ffmpeg, { timeoutMs: 3000 })
    }
    preview ??= buf
    if (preview.length > 160_000) return quietly('缺少可用缩略图')
    const result = verdict(
      await describe({ data: preview.toString('base64'), mediaType: mimeOf(preview) }),
    )
    seen.add(digest)
    return result
  })
}
