// Only numeric V2 betas participate in rolling cleanup. Unknown suffixes are kept.
export function betaParts(tag: string) {
  const match = /^v2\.(0|[1-9]\d*)\.(0|[1-9]\d*)-beta\.(0|[1-9]\d*)$/i.exec(tag)
  return match ? match.slice(1).map(BigInt) : null
}

export function v2ReleaseKind(tag: string) {
  if (/^v2\.\d+\.\d+$/.test(tag)) return 'stable'
  if (/^v2\.\d+\.\d+-candy(?:\.\d+)?$/i.test(tag)) return 'candy'
  return betaParts(tag) ? 'beta' : 'preview'
}

export function isStableV2Tag(tag: string) {
  const kind = v2ReleaseKind(tag)
  return kind === 'stable' || kind === 'candy'
}
