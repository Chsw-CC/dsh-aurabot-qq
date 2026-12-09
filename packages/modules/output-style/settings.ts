export const toneLevels = ['light', 'normal', 'max'] as const
export type ToneStrength = 'off' | (typeof toneLevels)[number]

export interface ToneSettings {
  toneEnabled: boolean
  strength: (typeof toneLevels)[number]
  grammar: boolean
  marks: ToneStrength
  maxHistoryTurns: number
}

export const defaultTone: ToneSettings = {
  toneEnabled: true,
  strength: 'light',
  grammar: true,
  marks: 'light',
  maxHistoryTurns: 20,
}

export function toneSettings(raw: Partial<ToneSettings> = {}): ToneSettings {
  const rawTurns = Number(raw.maxHistoryTurns)
  return {
    toneEnabled: typeof raw.toneEnabled === 'boolean' ? raw.toneEnabled : defaultTone.toneEnabled,
    strength: toneLevels.includes(raw.strength) ? raw.strength : defaultTone.strength,
    grammar: raw.grammar ?? defaultTone.grammar,
    marks: raw.marks === 'off' || toneLevels.includes(raw.marks) ? raw.marks : defaultTone.marks,
    maxHistoryTurns:
      Number.isInteger(rawTurns) && rawTurns >= 1 && rawTurns <= 50
        ? rawTurns
        : defaultTone.maxHistoryTurns,
  }
}
