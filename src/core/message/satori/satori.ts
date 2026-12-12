import { normalize, parse, type Element, type ElementSource } from '../element/element.ts'
import type { Capability } from '../../../types/adapter/bot.ts'

export const standardMessageElements = [
  ['text', 'text'],
  ['at', 'at'],
  ['image', 'img'],
  ['voice', 'audio'],
  ['video', 'video'],
  ['file', 'file'],
  ['quote', 'quote'],
  ['forward', 'message forward'],
  ['sharp', 'sharp'],
  ['emoji', 'emoji'],
  ['button', 'button'],
  ['a', 'a'],
  ['br', 'br'],
  ['p', 'p'],
  ['b', 'b'],
  ['i', 'i'],
  ['u', 'u'],
  ['s', 's'],
  ['spl', 'spl'],
  ['code', 'code'],
  ['sup', 'sup'],
  ['sub', 'sub'],
] as const satisfies ReadonlyArray<readonly [Capability, string]>

const TO_SATORI: Record<string, string> = {
  text: 'text',
  at: 'at',
  image: 'img',
  voice: 'audio',
  video: 'video',
  file: 'file',
  quote: 'quote',
  forward: 'message',
  br: 'br',
}

const FROM_SATORI: Record<string, string> = {
  img: 'image',
  audio: 'voice',
}

const ATTR_OUT: Record<string, string> = { url: 'src' }
const ATTR_IN: Record<string, string> = { src: 'url' }

function alias(names: Record<string, string>, key: string): string {
  return Object.hasOwn(names, key) ? names[key] : key
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeAttr(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
}

function render(element: Element): string {
  const type = alias(TO_SATORI, element.type)
  if (element.type === 'text') return escapeText(String(element.attrs.content ?? ''))
  const attributes =
    element.type === 'forward' ? { ...element.attrs, forward: true } : element.attrs
  const attrs = Object.entries(attributes)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) =>
      value === true
        ? ' ' + alias(ATTR_OUT, key)
        : ` ${alias(ATTR_OUT, key)}="${escapeAttr(value)}"`,
    )
    .join('')
  if (!element.children || !element.children.length) return `<${type}${attrs}/>`
  return `<${type}${attrs}>${element.children.map(render).join('')}</${type}>`
}

export function toSatoriBody(source: ElementSource): string {
  return normalize(source).map(render).join('')
}

export function toSatori(source: ElementSource): string {
  return `<message>${toSatoriBody(source)}</message>`
}

export function fromSatori(xml: string, accept?: (type: string) => boolean): Element[] {
  const roots = parse(String(xml ?? ''), accept)

  const body =
    roots.length === 1 && roots[0].type === 'message' && !Object.keys(roots[0].attrs).length
      ? roots[0].children || []
      : roots
  return normalize(body.map(convert))
}

function convert(element: Element): Element {
  const forward =
    element.type === 'message' &&
    (element.attrs.forward === true || element.attrs.forward === 'true')
  const type = forward ? 'forward' : alias(FROM_SATORI, element.type)
  const attrs: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(element.attrs)) attrs[alias(ATTR_IN, key)] = value
  if (forward) delete attrs.forward
  return element.children?.length
    ? { type, attrs, children: element.children.map(convert) }
    : { type, attrs }
}
