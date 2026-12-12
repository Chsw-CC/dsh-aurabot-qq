import { readJson, writeJson } from '../../../../src/core/store/index.ts'

export interface HubStats {
  received: number
  sent: number
  voice: number
  images: number
  videos: number
  stickers: number
  errors: number
  day: string
}

const KEYS = ['received', 'sent', 'voice', 'stickers', 'images', 'videos', 'errors'] as const

const empty = (day: string): HubStats => ({
  received: 0,
  sent: 0,
  voice: 0,
  stickers: 0,
  images: 0,
  videos: 0,
  errors: 0,
  day,
})

export function createStats({ file, log }) {
  let value: HubStats = (() => {
    const today = new Date().toDateString()
    try {
      const saved = readJson(file, null)
      if (saved && typeof saved === 'object' && saved.day === today) {
        const next = empty(today)
        for (const k of KEYS) {
          const n = Number(saved[k])
          if (Number.isFinite(n) && n >= 0) next[k] = Math.floor(n)
        }
        return next
      }
    } catch (error) {
      log.debug('今日统计读不出来，从零开始：', error.message)
    }
    return empty(today)
  })()

  let dirty = false
  let timer = null

  function save(force = false) {
    if (force && timer) {
      clearTimeout(timer)
      timer = null
    }
    if (!dirty && !force) return
    dirty = false
    try {
      writeJson(file, value)
    } catch (error) {
      log.debug('今日统计写盘失败：', error.message)
    }
  }

  function schedule() {
    if (timer) return
    timer = setTimeout(() => {
      timer = null
      save()
    }, 5000)
    timer.unref?.()
  }

  function bump(key: keyof Omit<HubStats, 'day'>) {
    const day = new Date().toDateString()
    if (value.day !== day) value = empty(day)
    value[key]++
    dirty = true
    schedule()
  }

  return {
    get value() {
      const today = new Date().toDateString()
      if (value.day !== today) value = empty(today)
      return value
    },
    bump,
    save,
  }
}
