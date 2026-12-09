import type { Target, TargetType } from '../../types/core/target.ts'

export interface Room {
  kind: TargetType
  id: string
  platform: string
  botId: string
}

const PATTERN = /^(group|private|channel):([^#]+)#([^/]+)\/(.+)$/

export function roomKey(target: Pick<Target, 'platform' | 'botId' | 'type' | 'id'>): string {
  return `${target.type}:${encodeURIComponent(String(target.id))}#${target.platform}/${target.botId}`
}

export function roomOf(key: unknown): Room | null {
  const match = PATTERN.exec(String(key ?? ''))
  if (!match) return null
  const [, kind, raw, platform, botId] = match
  try {
    return { kind: kind as TargetType, id: decodeURIComponent(raw), platform, botId }
  } catch {
    return null
  }
}

export const roomId = (key: unknown) => roomOf(key)?.id ?? ''
export const isGroupRoom = (key: unknown) => roomOf(key)?.kind === 'group'
export function isSharedRoom(key: unknown): boolean {
  const kind = roomOf(key)?.kind
  return kind === 'group' || kind === 'channel'
}
export const sharedRoomId = (key: unknown) => (isSharedRoom(key) ? roomId(key) : '')
export const isPrivateRoom = (key: unknown) => roomOf(key)?.kind === 'private'
export const groupOf = (key: unknown) => (isGroupRoom(key) ? roomId(key) : '')
export const userOf = (key: unknown) => (isPrivateRoom(key) ? roomId(key) : '')

export function targetOfRoom(key: unknown): Target | null {
  const room = roomOf(key)
  return room ? { platform: room.platform, botId: room.botId, type: room.kind, id: room.id } : null
}

export function targetForAccount(key: unknown, bot: { platform: string; id: string } | undefined) {
  const target = targetOfRoom(key)
  return target && bot && target.platform === bot.platform && target.botId === bot.id
    ? target
    : undefined
}

export function scopeOfRoom(key: unknown) {
  const room = roomOf(key)
  return room ? { platform: room.platform, botId: room.botId } : null
}

export function sameRoomAccount(left: unknown, right: unknown): boolean {
  const a = roomOf(left)
  const b = roomOf(right)
  return Boolean(a && b && a.platform === b.platform && a.botId === b.botId)
}

export function sameRoomKind(key: unknown, kind: TargetType, id: string): boolean {
  const room = roomOf(key)
  return Boolean(room && room.kind === kind && room.id === String(id))
}
