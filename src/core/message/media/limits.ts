export const defaultMediaLimits = { maxImages: 8 }

function bounded(value: unknown, fallback: number, max: number) {
  const n = Number(value)
  return Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), max) : fallback
}

export function mediaLimits(value?: Partial<typeof defaultMediaLimits>) {
  return {
    maxImages: bounded(value?.maxImages, defaultMediaLimits.maxImages, 16),
  }
}

export function fileLimitBytes(config: { files?: { maxMB?: number } }) {
  return bounded(config.files?.maxMB, 50, 2048) * 1048576
}
