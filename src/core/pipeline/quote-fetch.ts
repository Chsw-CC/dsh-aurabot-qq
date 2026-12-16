import type { Message } from '../../types/adapter/bot.ts'
import type { MessageQuote } from '../../types/core/session.ts'

export const fetchedQuotes = new WeakMap<MessageQuote, Message | null>()

export async function withinQuoteBudget<T>(work: () => Promise<T>, ms = 1500) {
  if (ms <= 0) return
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work(),
      new Promise<undefined>((done) => {
        timer = setTimeout(() => done(undefined), ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
