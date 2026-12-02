import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fileLimitBytes } from '../../../src/core/message/media/limits.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'

/** 上传编码后的字节，网关可以运行在另一台机器上。 */
export async function qqVoiceData(ctx: PluginContext, source: string): Promise<string> {
  const silk = ctx.silk
  if (!silk) throw Error('请启用「Silk 注册」服务后发送 QQ 语音')
  let file = source
  let temp: string | undefined
  try {
    if (source.startsWith('file:')) file = fileURLToPath(source)
    else if (!isAbsolute(source)) {
      const limit = fileLimitBytes(ctx.root.config)
      let bytes: Buffer
      if (/^https?:\/\//i.test(source)) bytes = await ctx.media.download(source, limit)
      else {
        const prefix = /^(?:base64:\/\/|data:[^,;]+;base64,)/i.exec(source)
        if (!prefix) throw Error('语音需要本地绝对路径、音频数据或 HTTP 地址')
        if (source.length - prefix[0].length > Math.ceil(limit / 3) * 4) throw Error('语音超过文件大小上限')
        bytes = Buffer.from(source.slice(prefix[0].length), 'base64')
      }
      if (!bytes.length || bytes.length > limit) throw Error('音频为空或超过文件大小上限')
      temp = file = ctx.tempDir(randomUUID() + '.audio')
      await mkdir(dirname(temp), { recursive: true })
      await writeFile(temp, bytes, { flag: 'wx' })
    }
    return (await readFile(await silk.transfer(file))).toString('base64')
  } finally { if (temp) await rm(temp, { force: true }) }
}
