import { accountOwners } from '../config/owners.ts'
import { randomBytes } from 'node:crypto'
import { allowNewOwnerChats } from '../../chat/inbound/filter/global-access.ts'
import type { AurabotConfig } from '../config/shape/defaults.ts'

export function createOwnerPairing(
  get: () => AurabotConfig,
  save: (next: AurabotConfig) => unknown,
) {
  const pending = new Map<string, { code: string; expires: number }>()
  const scope = (platform: string, bot: string, self: string) =>
    JSON.stringify([platform, bot, self])
  const bound = (platform: string, bot: string) =>
    accountOwners(get(), platform, bot).some((row) => (row.role ?? 5) === 5)
  return {
    issue(platform: string, bot: string, self: string) {
      if (bound(platform, bot)) throw Error('此机器人已绑定主人。请由主人在聊天中授权管理员。')
      for (const [key, entry] of pending) if (entry.expires <= Date.now()) pending.delete(key)
      const entry = {
        code: 'AB-' + randomBytes(10).toString('hex'),
        expires: Date.now() + 5 * 60_000,
      }
      pending.set(scope(platform, bot, self), entry)
      return entry
    },
    redeem(platform: string, botId: string, self: string, userId: string, code: string) {
      const key = scope(platform, botId, self)
      const entry = pending.get(key)
      if (
        !entry ||
        entry.expires <= Date.now() ||
        entry.code !== code ||
        self === userId ||
        !userId
      )
        return false
      const cfg = get()
      if (bound(platform, botId)) return false
      const owner = { platform, botId, userId, role: 5 } as const
      const owners = cfg.owners.filter(
        (row) => !(row.platform === platform && row.botId === botId && row.userId === userId),
      )
      save({
        ...cfg,
        owners: [...owners, owner],
        inboundAccess: allowNewOwnerChats(cfg.inboundAccess, [owner]),
      })
      pending.delete(key)
      return true
    },
  }
}
export type OwnerPairing = ReturnType<typeof createOwnerPairing>
