import fs from 'node:fs'
import { join } from 'node:path'
import { KNOWN_STATES, LEDGER_FILE, LEDGER_MAX_ITEMS, LEDGER_VERSION } from './constants.ts'
import type { LedgerItem, OutboundStats } from './helpers.ts'

export interface CreateLedgerOptions {
  dataDir: string | null
  log: (message: string) => void
  now: () => number
  fsEnabled: boolean
  onDiscard: (item: LedgerItem, reason: string) => void
  stats: OutboundStats
}

export function createLedger({
  dataDir,
  log,
  now,
  fsEnabled,
  stats,
  onDiscard,
}: CreateLedgerOptions) {
  const items = new Map<string, LedgerItem>()

  function loadLedger(): void {
    items.clear()
    if (!fsEnabled) return
    try {
      const file = join(dataDir as string, LEDGER_FILE)
      if (!fs.existsSync(file)) return
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
      const list: unknown[] = Array.isArray(parsed && parsed.items) ? parsed.items : []
      for (const raw of list) {
        const it = raw as LedgerItem
        if (!it || !it.deliveryId) continue
        const state = KNOWN_STATES.includes(String(it.state)) ? it.state : 'pending'
        items.set(String(it.deliveryId), { ...it, state })
      }
    } catch (err) {
      stats.errors++
      log(
        `[outbound-policy] 账本读取失败，按空账本继续：${err instanceof Error ? err.message : err}`,
      )
      items.clear()
    }
  }

  function saveLedger(): void {
    if (!fsEnabled) return
    try {
      if (!fs.existsSync(dataDir as string)) fs.mkdirSync(dataDir as string, { recursive: true })
      const payload = { version: LEDGER_VERSION, items: ledgerArray() }
      const file = join(dataDir as string, LEDGER_FILE)
      const tmp = `${file}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8')
      fs.renameSync(tmp, file)
    } catch (err) {
      stats.errors++
      log(`[outbound-policy] 账本落盘失败：${err instanceof Error ? err.message : err}`)
    }
  }

  function getItem(deliveryId: unknown): LedgerItem | null {
    if (deliveryId === null || deliveryId === undefined) return null
    return items.get(String(deliveryId)) || null
  }

  function ledgerArray(): LedgerItem[] {
    return Array.from(items.values()).sort((a, b) => (a.at || 0) - (b.at || 0))
  }

  function putItem(entry: LedgerItem): LedgerItem {
    items.set(entry.deliveryId, entry)
    return entry
  }

  function setState(
    item: LedgerItem | null,
    state: string,
    extra: Record<string, unknown> = {},
  ): LedgerItem | null {
    if (!item) return null
    item.state = state
    item.updatedAt = now()
    Object.assign(item, extra)
    return item
  }

  function sweepExpired(): boolean {
    const t = now()
    let dirty = false
    for (const it of items.values()) {
      if (it.state !== 'pending' || !it.ttl) continue
      const exp = Number(it.at || 0) + Number(it.ttl)
      if (Number.isFinite(exp) && t >= exp) {
        setState(it, 'expired')
        onDiscard(it, 'expired')
        dirty = true
      }
    }
    return dirty
  }

  function trimLedger(): boolean {
    if (items.size <= LEDGER_MAX_ITEMS) return false
    const all = ledgerArray()
    const evictOrder = [
      ...all.filter((it) => it.state !== 'pending'),
      ...all.filter((it) => it.state === 'pending'),
    ]
    let removed = false
    for (const it of evictOrder) {
      if (items.size <= LEDGER_MAX_ITEMS) break
      items.delete(it.deliveryId)
      if (it.state === 'pending') onDiscard(it, 'evicted')
      removed = true
    }
    return removed
  }

  function dropPending(predicate: (item: LedgerItem) => boolean, reason: string): number {
    let changed = 0
    for (const it of items.values()) {
      if (it.state !== 'pending') continue
      if (!predicate(it)) continue
      setState(it, 'dropped', { dropReason: reason })
      onDiscard(it, reason)
      changed++
    }
    return changed
  }

  function supersede(key: string): number {
    return dropPending((it) => it.key === key, 'superseded')
  }

  loadLedger()

  return {
    items,
    loadLedger,
    saveLedger,
    getItem,
    ledgerArray,
    putItem,
    setState,
    sweepExpired,
    trimLedger,
    dropPending,
    supersede,
  }
}
