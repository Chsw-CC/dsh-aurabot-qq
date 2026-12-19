export const VOLCANO_CLONE_MODELS = [
  { value: 'seed-icl-2.0', label: '声音复刻 2.0' },
  { value: 'seed-icl-1.0', label: '声音复刻 1.0（字符版）' },
  { value: 'seed-icl-1.0-concurr', label: '声音复刻 1.0（并发版）' },
]

export const DEFAULT_VOLCANO_CLONE_MODEL = VOLCANO_CLONE_MODELS[0].value

export function normalizeVolcanoCloneModel(value: unknown) {
  return VOLCANO_CLONE_MODELS.find((model) => model.value === value)?.value
    ?? DEFAULT_VOLCANO_CLONE_MODEL
}
