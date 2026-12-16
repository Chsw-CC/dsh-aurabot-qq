import { mimeOf } from '../../../src/core/message/media/inspect.ts'

export function isArk(c) {
  if (c.provider === 'ark') return true
  if (c.provider !== 'openai') return false
  try {
    return /^ark\.[a-z0-9-]+\.volces\.com$/i.test(new URL(c.baseUrl).hostname)
  } catch {
    return false
  }
}

export function arkRequest(c, prompt, refs: Buffer[]) {
  if (c.gif) throw Error('火山方舟暂不支持 GIF')
  const images = refs.map((buf) => {
    const type = mimeOf(buf)
    if (
      !/^image\/(jpeg|png|webp|bmp|tiff|gif|heic|heif)$/.test(type) ||
      buf.length > 30 * 1024 * 1024
    )
      throw Error('火山方舟参考图格式不支持或超过 30 MB')
    return 'data:' + type + ';base64,' + buf.toString('base64')
  })
  return {
    path: 'generations',
    requestBody: undefined,
    body: {
      model: c.model,
      prompt,
      size: c.size,
      response_format: 'url',
      ...(images.length ? { image: images.length === 1 ? images[0] : images } : {}),
    },
  }
}
