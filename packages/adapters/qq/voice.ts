import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { fileLimitBytes } from '../../../src/core/message/media/limits.ts'
import { h, type Element } from '../../../src/core/message/element/element.ts'
import { voiceUrl } from '../../../src/core/message/element/voice-element.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { audioFormat } from '../../../src/core/message/media/audio-input.ts'

export type ReleaseFile = (remove: () => Promise<void>) => void

export function silkVoice(url: string): Element {
  const source = isAbsolute(url) ? pathToFileURL(url).href : url
  return h('silk', {}, [h('voice', {}, [h.text(source)])])
}

export async function prepareVoice(
  ctx: PluginContext,
  node: Element,
  release: ReleaseFile,
): Promise<Element> {
  const voice = node.type === 'silk' ? node.children?.find((child) => child.type === 'voice') : node
  if (voice?.type !== 'voice') throw Error('缺少语音元素')
  const source = voiceUrl(voice)
  const limit = fileLimitBytes(ctx.root.config)
  let file = source.startsWith('file:') ? fileURLToPath(source) : source
  if (isAbsolute(file)) {
    const info = await stat(file)
    if (!info.isFile() || !info.size || info.size > limit) throw Error('音频为空或超过文件大小上限')
  } else {
    let bytes: Buffer
    if (/^https?:\/\//i.test(source)) bytes = await ctx.media.download(source, limit)
    else {
      const prefix = /^(?:base64:\/\/|data:[^,;]+;base64,)/i.exec(source)
      if (!prefix) throw Error('语音需要本地绝对路径、音频数据或 HTTP 地址')
      if (source.length - prefix[0].length > Math.ceil(limit / 3) * 4)
        throw Error('语音超过文件大小上限')
      bytes = Buffer.from(source.slice(prefix[0].length), 'base64')
    }
    if (!bytes.length || bytes.length > limit) throw Error('音频为空或超过文件大小上限')
    file = ctx.tempDir(randomUUID() + '.' + audioFormat(bytes, 'audio'))
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, bytes, { flag: 'wx' })
    release(() => rm(file, { force: true, maxRetries: 3 }))
  }
  const local = h('voice', {}, [h.text(pathToFileURL(file).href)])
  if (node.type !== 'silk') return local
  const { silkCodec } = await import('../../internal/silk/index.ts')
  const encoded = await silkCodec(ctx).transfer(fileURLToPath(voiceUrl(local)))
  return h('silk', {}, [h.text(pathToFileURL(encoded).href)])
}

export async function qqVoiceData(ctx: PluginContext, node: Element): Promise<string> {
  let cleanup: (() => Promise<void>) | undefined
  try {
    const result = await prepareVoice(ctx, node, (remove) => {
      cleanup = remove
    })
    return (await readFile(fileURLToPath(voiceUrl(result)))).toString('base64')
  } finally {
    await cleanup?.()
  }
}
