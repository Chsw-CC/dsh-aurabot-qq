import { isElement, normalize, toText, type Element, type ElementSource } from './element.ts'

export type VoiceResolver = (text: string) => Promise<string>

const VOICE_TAG_RE = /<voice[\s>/]/i

export function hasVoiceText(source: string): boolean {
  return VOICE_TAG_RE.test(String(source ?? ''))
}

export function voiceUrl(element: Element): string {
  const { url, file, src } = element.attrs
  if (url || file || src) return String(url || file || src).trim()
  if (!element.children?.every((child) => child.type === 'text')) return ''
  const body = toText(element.children).trim()
  return /^(?:https?:\/\/|file:\/\/\/|base64:\/\/|data:[^,;]+;base64,)\S+$/i.test(body) ? body : ''
}

function voiceTextOf(element: Element): string {
  const children = String(toText(element.children ?? [])).trim()
  if (children) return children
  return String(element.attrs.content ?? element.attrs.text ?? '').trim()
}

export async function resolveVoice(
  source: ElementSource,
  speak: VoiceResolver,
  log?: { warn: (...args: any[]) => void },
): Promise<Element[]> {
  const elements = normalize(source)
  const walk = async (list: Element[]): Promise<Element[]> => {
    const out: Element[] = []
    for (const element of list) {
      if (element.type !== 'voice') {
        out.push(
          element.children?.length
            ? { ...element, children: await walk(element.children) }
            : element,
        )
        continue
      }
      if (voiceUrl(element)) {
        out.push(element)
        continue
      }
      const text = voiceTextOf(element)
      if (!text) {
        out.push(element)
        continue
      }
      try {
        const url = String((await speak(text)) ?? '').trim()
        if (!url) throw new Error('TTS 返回了空地址')
        out.push({ type: 'voice', attrs: { ...element.attrs, url } })
      } catch (error) {
        log?.warn(`语音没合成出来，这条改发文字：${String((error as Error)?.message ?? error)}`)
        out.push({ type: 'text', attrs: { content: text } })
      }
    }
    return out
  }
  return walk(elements)
}

export function needsVoiceResolve(source: ElementSource): boolean {
  if (typeof source === 'string') return hasVoiceText(source)
  const list = Array.isArray(source) ? source : source ? [source] : []
  return list.some(function check(element): boolean {
    if (!isElement(element)) return false
    if (element.type === 'voice' && !voiceUrl(element)) return true
    return (element.children ?? []).some(check)
  })
}
