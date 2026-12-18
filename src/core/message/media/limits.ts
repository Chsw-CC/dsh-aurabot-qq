export const defaultMediaLimits = { maxImages: 8, cacheEnabled: true, cacheHours: 12, cacheGB: 10, cacheLarge: true }

function bounded(value: unknown, fallback: number, max: number) {
  const n = Number(value)
  return Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), max) : fallback
}

export function mediaLimits(value?: Partial<typeof defaultMediaLimits>) {
  return {
    cacheEnabled: value?.cacheEnabled !== false,
    cacheHours: Math.max(6, bounded(value?.cacheHours, 12, 720)),
    cacheGB: bounded(value?.cacheGB, 10, 1024),
    cacheLarge: value?.cacheLarge !== false,
    maxImages: bounded(value?.maxImages, defaultMediaLimits.maxImages, 16),
  }
}

export function fileLimitBytes(config: { files?: { maxMB?: number } }) {
  return bounded(config.files?.maxMB, 50, 2048) * 1048576
}
