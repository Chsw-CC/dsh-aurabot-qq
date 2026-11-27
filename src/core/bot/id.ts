export const CHAT_ID = /^[\w.@:-]{1,64}$/

export const isChatId = (value: unknown): value is string => typeof value === 'string' && CHAT_ID.test(value)

export function chatId(value: unknown): string {
  const id = String(value ?? '').trim()
  return CHAT_ID.test(id) ? id : ''
}

export const chatIdList = (value: unknown): string[] =>
  [...new Set((Array.isArray(value) ? value : String(value || '').split(/[\s,，;；]+/)).map(chatId).filter(Boolean))]
