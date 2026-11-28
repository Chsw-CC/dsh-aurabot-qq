import type { Element, Ctx } from '../../sdk/aurabot.d.ts'

const fold = (text: string) => text.normalize('NFKC').toLowerCase()
const metadata = ['alt', 'title', 'name', 'filename', 'href', 'url', 'src']

function searchable(elements: Element[]) {
  const text: string[] = [], fields: string[] = []
  const visit = (el: Element) => {
    if (el.type === 'text') text.push(String(el.attrs.content || ''))
    if (el.type === 'br') text.push('\n')
    for (const key of metadata) {
      const value = el.attrs[key]
      const upload = ['src', 'url'].includes(key) && ['image', 'audio', 'voice', 'video', 'file'].includes(el.type)
      if (upload && typeof value === 'string' && /^(?:file:|[a-z]:[\\/]|\/(?!\/)|\\\\)/i.test(value)) continue
      if (typeof value === 'string' && !/^(?:data:|base64:\/\/)/i.test(value)) fields.push(value)
    }
    el.children?.forEach(visit)
  }
  elements.forEach(visit)
  return [text.join(''), ...fields]
}

export function apply(ctx: Ctx) {
  let saved = ''
  let expressions: RegExp[] = []
  let invalid = false
  ctx.on('before-send', ({ elements, platform, botId }) => {
    const patterns = ctx.config.patterns ?? []
    const revision = JSON.stringify(patterns)
    if (saved !== revision) {
      saved = revision
      try {
        expressions = patterns.filter(Boolean).map(source => new RegExp(source, 'iu'))
        invalid = false
      } catch {
        invalid = true
        ctx.logger.warn('出站正则格式无效，发送已暂停')
      }
    }
    if (invalid) return false
    const content = searchable(elements)
    const folded = content.map(fold)
    const keywords = (ctx.config.keywords ?? []).map(word => fold(word.trim())).filter(Boolean)
    if (keywords.some(word => folded.some(field => field.includes(word))) ||
        expressions.some(pattern => content.some(field => pattern.test(field)))) {
      ctx.logger.warn('已拦截含敏感内容的出站消息（' + platform + ' / ' + botId + '）')
      return false
    }
  })
}
