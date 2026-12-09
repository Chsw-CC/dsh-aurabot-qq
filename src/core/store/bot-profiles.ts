import type { Database } from 'minato'

export interface BotProfileRow {
  instance: string
  platform: string
  botId: string
  selfId: string
  name: string
  avatar: string
  updatedAt: number
}

export interface BotProfileObservation {
  instance: string
  platform?: string
  id?: string
  selfId?: string
  status?: string
  nickname?: string
  avatar?: string
}

declare module 'minato' {
  interface Tables {
    bot_profile: BotProfileRow
  }
}

export const botProfileModel = {
  instance: 'string',
  platform: 'string',
  botId: 'string',
  selfId: 'string',
  name: 'string',
  avatar: 'string',
  updatedAt: 'double',
} as const

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function nextProfile(
  existing: BotProfileRow | undefined,
  row: BotProfileObservation,
  now: number,
): BotProfileRow | null {
  const instance = clean(row.instance)
  if (!instance || row.status !== 'online') return null
  const observedName = clean(row.nickname)
  const observedAvatar = clean(row.avatar)
  const observedSelfId = clean(row.selfId)
  const observedPlatform = clean(row.platform)
  const observedBotId = clean(row.id)
  const name = observedName || existing?.name || ''
  const avatar = observedAvatar || existing?.avatar || ''
  const selfId = observedSelfId || existing?.selfId || ''
  const platform = observedPlatform || existing?.platform || ''
  const botId = observedBotId || existing?.botId || ''
  if (!name && !avatar && !selfId) return null
  if (
    existing &&
    existing.name === name &&
    existing.avatar === avatar &&
    existing.selfId === selfId &&
    existing.platform === platform &&
    existing.botId === botId
  ) {
    return null
  }
  return { instance, platform, botId, selfId, name, avatar, updatedAt: now }
}

export function createBotProfiles() {
  let db: Database | undefined
  let closed = false
  const cache = new Map<string, BotProfileRow>()
  const pending = new Set<string>()
  let tail: Promise<unknown> = Promise.resolve()

  function enqueue(work: (service: Database) => Promise<void>) {
    const service = db
    if (!service || closed) return tail
    const next = tail.then(async () => {
      if (!service || service !== db || closed) return
      await work(service)
    })
    tail = next.catch(() => {})
    return next
  }

  async function attach(service: Database) {
    if (closed) throw Error('机器人档案表已关闭')
    service.extend('bot_profile', botProfileModel as any, { primary: 'instance' })
    await service.prepared()
    const stored = await service.get('bot_profile', {})
    const dbMap = new Map<string, BotProfileRow>()
    for (const entry of stored) dbMap.set(entry.instance, entry)
    const toUpsert: BotProfileRow[] = []
    for (const [instance, row] of cache.entries()) {
      const saved = dbMap.get(instance)
      if (
        pending.has(instance) ||
        !saved ||
        saved.name !== row.name ||
        saved.avatar !== row.avatar ||
        saved.selfId !== row.selfId ||
        saved.platform !== row.platform ||
        saved.botId !== row.botId
      ) {
        const merged: BotProfileRow = {
          instance,
          platform: row.platform || saved?.platform || '',
          botId: row.botId || saved?.botId || '',
          selfId: row.selfId || saved?.selfId || '',
          name: row.name || saved?.name || '',
          avatar: row.avatar || saved?.avatar || '',
          updatedAt: row.updatedAt || Date.now(),
        }
        if (
          !saved ||
          saved.name !== merged.name ||
          saved.avatar !== merged.avatar ||
          saved.selfId !== merged.selfId ||
          saved.platform !== merged.platform ||
          saved.botId !== merged.botId
        ) {
          toUpsert.push(merged)
        }
        dbMap.set(instance, merged)
      }
    }
    if (toUpsert.length) await service.upsert('bot_profile', toUpsert)
    pending.clear()
    cache.clear()
    for (const [instance, row] of dbMap.entries()) cache.set(instance, row)
    db = service
    return () => {
      if (db === service) db = undefined
    }
  }

  function get(instance: string): BotProfileRow | undefined {
    return cache.get(instance)
  }

  function all(): BotProfileRow[] {
    return [...cache.values()]
  }

  function sync(rows: readonly BotProfileObservation[]): Promise<unknown> {
    if (closed) return Promise.resolve()
    const now = Date.now()
    const changed: BotProfileRow[] = []
    for (const row of rows) {
      const updated = nextProfile(cache.get(row.instance), row, now)
      if (!updated) continue
      cache.set(updated.instance, updated)
      if (db) changed.push(updated)
      else pending.add(updated.instance)
    }
    if (!changed.length) return tail
    return enqueue(async (service) => {
      await service.upsert('bot_profile', changed)
    })
  }

  function remove(instance: string): Promise<unknown> {
    const key = clean(instance)
    if (!key) return tail
    cache.delete(key)
    pending.delete(key)
    return enqueue(async (service) => {
      await service.remove('bot_profile', { instance: key })
    })
  }

  function flush(): Promise<unknown> {
    return tail
  }

  function close() {
    closed = true
    db = undefined
    cache.clear()
    pending.clear()
  }

  return { attach, get, all, sync, remove, flush, close }
}

export type BotProfiles = ReturnType<typeof createBotProfiles>
