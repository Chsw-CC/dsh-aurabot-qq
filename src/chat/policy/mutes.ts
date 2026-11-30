import { dataDir, readJson, writeJson } from '../../core/store/index.ts'

export interface Mutes {
  pace(room: string): 'quiet' | 'chatty' | undefined
  setPace(room: string, mode: 'quiet' | 'chatty'): void
  muted(room: string, now?: number): boolean
  set(room: string, minutes: number): void
  clear(room: string): void
  until(room: string): number | undefined
}

/** 每个聊天的闭嘴状态：房间键 → 截止毫秒，0 表示一直。 */
export function createMutes(): Mutes {
  const file = () => dataDir('mutes.json')
  const load = (): Record<string, number> => readJson(file(), {})
  const save = (map: Record<string, number>) => writeJson(file(), map)
  const paces = new Map<string, 'quiet' | 'chatty'>()
  return {
    pace: room => paces.get(room),
    setPace(room, mode) { paces.set(room, mode) },
    muted(room, now = Date.now()) {
      const map = load()
      if (!(room in map)) return false
      if (map[room] === 0 || map[room] > now) return true
      delete map[room]
      save(map)
      return false
    },
    set(room, minutes) {
      const map = load()
      map[room] = minutes > 0 ? Date.now() + minutes * 60_000 : 0
      save(map)
    },
    clear(room) {
      paces.delete(room)
      const map = load()
      if (!(room in map)) return
      delete map[room]
      save(map)
    },
    until: (room) => load()[room],
  }
}
