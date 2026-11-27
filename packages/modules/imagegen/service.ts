import type { GenerateImage, PluginContext } from '../../../src/types/plugin/ctx.ts'
import { h } from '../../../src/core/message/element/element.ts'
import { mimeOf } from '../../../src/core/message/media/inspect.ts'
import type { createImageGen } from './engine.ts'
import { resolvePainting } from './paintings.ts'

export function installImageService(ctx: PluginContext, engine: ReturnType<typeof createImageGen>) {
  let active = true
  ctx.effect(() => { active = false })
  const generate: GenerateImage = async (prompt, options = {}) => {
    if (!active || !engine.enabled()) throw Error('生图服务尚未就绪')
    if (!prompt?.trim()) throw Error('需要画面描述')
    const { references, ...settings } = options
    const result = await engine.generate(prompt.trim(), { ...settings, images: references?.map(image => Buffer.from(image)) })
    if (!active) throw Error('生图服务已卸载')
    return (Array.isArray(result) ? result : [result]).map(bytes => {
      const type = mimeOf(bytes)
      if (!type?.startsWith('image/')) throw Error('生成结果缺少可用图片')
      return h.image('data:' + type + ';base64,' + bytes.toString('base64'))
    })
  }
  ctx.provide('generateImage', { generate })
  ctx.provide('paintings', { resolve: resolvePainting })
}
