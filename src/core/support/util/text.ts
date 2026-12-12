export function cleanText(text: unknown): string {
  const s = String(text ?? '')
  return s.isWellFormed()
    ? s
    : s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
}

export const clipText = (text: unknown, n: number): string =>
  [...cleanText(text)].slice(0, n).join('')

export function isBlank(text: unknown): boolean {
  const value = cleanText(text)
  return value.length === 0 || value.trim().length === 0
}

export const cleanContent = <T extends { type?: string; text?: string }>(content: T[]): T[] =>
  content.map((c) => (c?.type === 'text' ? { ...c, text: cleanText(c.text) } : c))
