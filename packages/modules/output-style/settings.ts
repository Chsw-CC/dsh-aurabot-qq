export const toneLevels = ['light', 'normal', 'max'] as const
export type ToneStrength = 'off' | typeof toneLevels[number]

export interface ToneSettings {
  toneEnabled: boolean
  strength: typeof toneLevels[number]
  seed: number
  grammar: boolean
  marks: ToneStrength
}

export const defaultTone: ToneSettings = {
  toneEnabled: true, strength: 'light', seed: 7, grammar: true, marks: 'light',
}

export function toneSettings(raw: Partial<ToneSettings> = {}): ToneSettings {
  return {
    toneEnabled: typeof raw.toneEnabled === 'boolean' ? raw.toneEnabled : defaultTone.toneEnabled,
    strength: toneLevels.includes(raw.strength) ? raw.strength : defaultTone.strength,
    seed: Number.isSafeInteger(raw.seed) ? raw.seed : defaultTone.seed,
    grammar: raw.grammar ?? defaultTone.grammar,
    marks: raw.marks === 'off' || toneLevels.includes(raw.marks) ? raw.marks : defaultTone.marks,
  }
}
