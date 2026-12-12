export const isOn = (section: unknown): boolean =>
  (section as { enabled?: unknown } | null | undefined)?.enabled !== false
