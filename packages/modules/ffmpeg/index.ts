import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { findFfmpeg } from '../../../src/core/runtime/executable.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { binaryBuild, installBinary } from './install.ts'

const execute = promisify(execFile)
export const kind = 'service'
export const name = 'FFmpeg'
export const description = '检测本机媒体工具，为插件提供音视频转码与处理。'
export { createFfmpegPanel as panel } from './panel.ts'

export function apply(ctx: PluginContext) {
  const lifetime = new AbortController()
  ctx.effect(() => lifetime.abort())
  const path = () => {
    const found = findFfmpeg(ctx.root.config.local?.ffmpegPath || '')
    return found ? resolve(found) : ''
  }
  const verify = async (file: string) => {
    const { stdout } = await execute(file, ['-version'], { timeout: 5000, windowsHide: true, signal: lifetime.signal })
    if (!/^ffmpeg version /im.test(stdout)) throw Error('所选程序未返回 FFmpeg 版本')
  }
  let pending: Promise<string> | undefined
  const service = {
    path,
    async run(args: string[], { timeoutMs = 120_000, signal, cwd }: { timeoutMs?: number; signal?: AbortSignal; cwd?: string } = {}) {
      const file = path()
      if (!file) throw Error('未找到 FFmpeg，请在服务插件里安装或指定路径')
      if (!Array.isArray(args) || args.some(arg => typeof arg !== 'string')) throw Error('FFmpeg 参数应为字符串数组')
      return execute(file, args, { encoding: 'buffer', timeout: timeoutMs, windowsHide: true, cwd, maxBuffer: 32 * 1024 * 1024,
        signal: signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal })
    },
  }
  ctx.provide('ffmpeg', service)
  ctx.server.get('/ffmpeg/status', () => ({ ok: true, path: path(), downloadable: Boolean(binaryBuild()) }))
  ctx.server.post('/ffmpeg/install', async () => {
    try {
      const existing = path()
      const file = existing || await (pending ??= installBinary(lifetime.signal, verify).finally(() => { pending = undefined }))
      return { ok: true, path: file }
    } catch (error) { return { ok: false, message: error instanceof Error ? error.message : '下载失败' } }
  })
  return { ...service, serviceReady: () => Boolean(path()), async testService() {
    const file = path()
    if (!file) throw Error('未找到 FFmpeg')
    await verify(file)
  } }
}
