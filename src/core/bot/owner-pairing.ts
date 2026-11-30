import { randomBytes } from 'node:crypto'
import { allowNewOwnerChats } from '../../chat/inbound/filter/global-access.ts'
import type { AurabotConfig } from '../config/shape/defaults.ts'

export function createOwnerPairing(get: () => AurabotConfig, save: (next: AurabotConfig) => unknown) {
  const pending = new Map<string, { code: string; expires: number }>()
  const scope = (platform: string, bot: string, self: string) => JSON.stringify([platform, bot, self])
  return {
    issue(platform: string, bot: string, self: string) {
      for (const [key, entry] of pending) if (entry.expires <= Date.now()) pending.delete(key)
      const entry = { code: 'AB-' + randomBytes(10).toString('hex'), expires: Date.now() + 5 * 60_000 }
      pending.set(scope(platform, bot, self), entry)
      return entry
    },
    redeem(platform: string, botId: string, self: string, userId: string, code: string) {
      const key = scope(platform, botId, self)
      const entry = pending.get(key)
      if (!entry || entry.expires <= Date.now() || entry.code !== code || self === userId || !userId) return false
      const cfg = get()
      const sameBot = cfg.owners.filter(row => row.platform === platform && (!row.botId || row.botId === botId))
      if (!sameBot.some(row => row.userId === userId)) {
        const role = sameBot.some(row => (row.role ?? 5) === 5) ? 4 : 5
        const owner = { platform, botId, userId, role } as const
        save({ ...cfg, owners: [...cfg.owners, owner], inboundAccess: allowNewOwnerChats(cfg.inboundAccess, [owner]) })
      }
      pending.delete(key)
      return true
    },
  }
}
export type OwnerPairing = ReturnType<typeof createOwnerPairing>
