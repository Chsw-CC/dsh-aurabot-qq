import { dataDir } from '../../../../src/core/store/index.ts'
import { assetStore } from './assets.ts'
import { createRecentMedia } from './recent.ts'
import type { Element } from '../../../../src/types/core/element.ts'
import { createImageNotes } from './image-notes.ts'
import { createStickerStash } from '../format/sticker.ts'

interface Log {
  warn(message: string, reason: string): void
}

export interface CachedQuote {
  deleted?: boolean
  ok?: boolean
  chatId?: string
  uid?: string
  time?: number
  at?: number
  images?: Element[]
  stickers?: Element[]
}

function openMedia(selfId: string, log: Log, base: string[], deps) {
  const path = (name: string) =>
    /^[\w.-]+$/.test(selfId) ? dataDir(...base, selfId, name) : undefined
  const assets = deps && path('assets') ? assetStore(path('assets'), deps.getConfig, deps.botOf, log) : undefined
  const lifetime = new AbortController()
  const images = createRecentMedia({ file: path('recent-media.json'), log })
  const stickers = createStickerStash(path('sticker-stash.json'))
  const files = new Map<string, Record<string, unknown>[]>()
  const quotes = new Map<string, CachedQuote>()
  return {
    selfId, assets,
    images,
    imageNotes: createImageNotes(path('image-notes.json')),
    stickers,
    files,
    quotes,
    signal: lifetime.signal,
    discard(chatId: string, ids: Set<string>) {
      assets?.discard(chatId, ids)
      images.discard(chatId, ids)
      stickers.clear(chatId, ids)
      const kept = files.get(chatId)?.filter(f => f.messageId && !ids.has(String(f.messageId)))
      if (kept?.length) files.set(chatId, kept)
      else files.delete(chatId)
      for (const id of ids) quotes.delete(chatId + '|' + id)
    },
    clear(chatId: string) {
      assets?.discard(chatId)
      images.clear(chatId)
      stickers.clear(chatId)
      files.delete(chatId)
      for (const key of quotes.keys()) if (key.startsWith(chatId + '|')) quotes.delete(key)
    },
    dispose() {
      lifetime.abort()
      assets?.dispose()
      images.dispose()
      stickers.dispose()
      files.clear()
      quotes.clear()
    },
  }
}

export type AccountMedia = ReturnType<typeof openMedia>

export function createMediaScope(account: () => string | null, log: Log, base = ['primary-media'], deps?: { getConfig: Function; botOf: Function }) {
  let media: AccountMedia | undefined
  let active = true
  function reset() {
    media?.dispose()
    media = undefined
  }
  return {
    current() {
      const id = active ? account() : null
      if (media && media.selfId !== id) reset()
      if (id === null) return undefined
      return (media ??= openMedia(id, log, base, deps))
    },
    reset,
    dispose() {
      active = false
      reset()
    },
  }
}
