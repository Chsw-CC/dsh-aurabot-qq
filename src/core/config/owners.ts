import { isObj } from './state/shared.ts'
import { roomKey, roomOf } from '../bot/room.ts'

export interface Owner {
  platform: string
  userId: string
  botId?: string
  role?: 4 | 5
  note?: string
}

type OwnerSession = { platform: string; userId: string; bot: { id: string } }
type OwnerInput = { owners?: unknown }

const identifier = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''

function readOwners(value: unknown): Owner[] {
  const seen = new Set<string>()
  const rows: Owner[] = []
  for (const row of Array.isArray(value) ? value : []) {
    if (!isObj(row)) continue
    const platform = typeof row.platform === 'string' ? row.platform.trim() : ''
    const userId = identifier(row.userId)
    const botId = identifier(row.botId)
    if (!platform || !userId || (row.botId != null && row.botId !== '' && !botId)) continue
    const key = JSON.stringify([platform, userId, botId])
    if (seen.has(key)) continue
    seen.add(key)
    const note = typeof row.note === 'string' ? row.note.trim() : ''
    const first = !rows.some(other => other.platform === platform && other.botId === (botId || undefined))
    const role = row.role === 4 || row.role === 5 ? row.role : first ? 5 : 4
    rows.push({ platform, userId, role, ...(botId && { botId }), ...(note && { note }) })
  }
  return rows
}

export function ownersOf(input: OwnerInput): Owner[] {
  return readOwners(input.owners)
}

export function isOwnerOf(cfg: { owners?: Owner[] }, source: OwnerSession | string | number, platform?: string, botId?: string): boolean {
  const session = source && typeof source === 'object' ? source : undefined
  const origin = session?.platform ?? platform
  const user = identifier(session?.userId ?? source)
  const bot = session?.bot?.id ?? botId
  if (!origin || !user) return false
  return Boolean((user === 'admin' && bot && sandboxAccount(origin, bot)) || cfg.owners?.some(row => row.platform === origin && row.userId === user && (!row.botId || row.botId === bot)))
}

type OwnerBot = { platform: string; id: string; status?: string }
let ownerBots: () => OwnerBot[] = () => []

let sandboxAccount: (platform: string, botId: string) => boolean = () => false

export const isSandboxAccount = (platform: string, botId: string) => sandboxAccount(platform, botId)

export function setOwnerBots(list: () => OwnerBot[], sandbox = (_platform: string, _id: string) => false) {
  ownerBots = list
  sandboxAccount = sandbox
  return () => { if (ownerBots === list) { ownerBots = () => []; sandboxAccount = () => false } }
}

function botFor(owner: Owner): string {
  if (owner.botId) return owner.botId
  const bots = ownerBots().filter(bot => bot.platform === owner.platform)
  return (bots.find(bot => bot.status === 'online') ?? bots[0])?.id ?? ''
}

export function primaryOwner(cfg: { owners?: Owner[] }): Owner | undefined {
  const live = ownerBots()
  return cfg.owners?.find(row => live.some(bot => bot.platform === row.platform && (!row.botId || bot.id === row.botId))) ?? cfg.owners?.[0]
}

export function ownerId(cfg: { owners?: Owner[] }): string {
  return primaryOwner(cfg)?.userId ?? ''
}

export function ownerRoom(cfg: { owners?: Owner[] }): string {
  const owner = primaryOwner(cfg)
  const botId = owner && botFor(owner)
  return botId ? roomKey({ platform: owner.platform, botId, type: 'private', id: owner.userId }) : ''
}

export function mainRoom(cfg: { owners?: Owner[] }, type: 'private' | 'group', id: string): string {
  const owner = primaryOwner(cfg)
  const botId = owner && botFor(owner)
  return botId && id ? roomKey({ platform: owner.platform, botId, type, id: String(id) }) : ''
}

export const personRoom = (cfg: { owners?: Owner[] }, userId: string) => mainRoom(cfg, 'private', userId)

export function isOwnerRoom(cfg: { owners?: Owner[] }, key: unknown): boolean {
  const room = roomOf(key)
  return room?.kind === 'private' && isOwnerOf(cfg, room.id, room.platform, room.botId)
}

export function ownersForRoom(cfg: { owners?: Owner[] }, key: unknown): string[] {
  const room = roomOf(key)
  return room ? ownersOn(cfg, room.platform, room.botId) : []
}

export function ownersOn(cfg: { owners?: Owner[] }, platform: string, botId: string): string[] {
  return (cfg.owners ?? []).filter(row => row.platform === platform && (!row.botId || row.botId === botId)).map(row => row.userId)
}
