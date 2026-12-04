// Adapted from dsh-fish-tone (MIT), see LICENSE in this directory.
export const FRAMES = [
  { id: 'not-but', name: '不是X而是Y', tier: 'strict', per1k: 0.06, re: /不是[^。！？]{1,24}(?:，\s*(?:这|那|它|就)?是|而是)/g },
  { id: 'most-de', name: '最…的是', tier: 'strict', per1k: 0.05, re: /最[^，。]{1,8}的是/g },
  { id: 'first-then', name: '先…再…', tier: 'strict', per1k: 0.01, re: /先[^，。]{1,10}再/g },
  { id: 'notonly', name: '不仅…更', tier: 'strict', per1k: 0.01, re: /不仅[^，。]{1,12}(?:更|还)/g },
  { id: 'de-copula', name: 'X的是Y', tier: 'soft', per1k: 0.37, re: /[^的，。！？]{1,8}的是[^，。]/g },
  { id: 'triple', name: '三段并列', tier: 'soft', per1k: 0.23, re: /[^，。、]{2,8}、[^，。、]{2,8}、[^，。、]{2,8}/g },
  { id: 'emdash', name: '破折号', tier: 'soft', per1k: 0.22, re: /——+|—/g, fix: 'comma' },
  { id: 'yue', name: '越…越', tier: 'soft', per1k: 0.16, re: /越[^，。]{1,8}越/g },
  { id: 'really', name: '真正/本质上', tier: 'soft', per1k: 0.17, re: /(?:真正|本质上|归根结底)/g },
  { id: 'roadmap', name: '首先/其次/综上', tier: 'soft', per1k: 0.5, re: /(?:首先|其次|综上所述|总而言之)/g },
]

const MB = new Map(FRAMES.map((f) => [f.id, f]))

export function budget(chars: number) {
  const out = {}
  for (const f of FRAMES) {
    const raw = (f.per1k * chars) / 1000
    out[f.id] = f.tier === 'soft'
      ? Math.max(chars >= 200 ? 1 : 0, Math.round(raw * 2))
      : Math.round(raw)
  }
  return out
}

export function scan(text: string) {
  const src = String(text ?? '')
  const rows = []
  for (const f of FRAMES) {
    const spans = [...src.matchAll(f.re)].map((m) => m[0])
    if (spans.length) rows.push({ id: f.id, name: f.name, tier: f.tier, count: spans.length, spans })
  }
  return rows
}

export function thin(text: string, opts: {skip?: (line: string) => boolean} = {}) {
  const src = String(text ?? '')
  const skip = opts.skip
  const lines = src.split('\n')
  const ok = lines.map((l) => !skip?.(l))
  const chars = [...lines.filter((_, i) => ok[i]).join('')].length
  if (chars < 80) return src
  const allow = budget(chars)

  const counts = new Map()
  for (let i = 0; i < lines.length; i++) {
    if (!ok[i]) continue
    for (const row of scan(lines[i])) counts.set(row.id, (counts.get(row.id) ?? 0) + row.count)
  }

  for (const [id, count] of counts) {
    const allowed = allow[id] ?? 0
    if (count <= allowed) continue
    const f = MB.get(id)
    if (!f?.fix) continue
    let surplus = count - allowed
    for (let i = 0; i < lines.length && surplus > 0; i++) {
      if (!ok[i]) continue
      lines[i] = lines[i].replace(f.re, (m) => {
        if (surplus <= 0) return m
        surplus -= 1
        return f.fix === 'comma' ? m.replace(/——+|—/g, '，').replace(/、/g, '，') : m
      })
    }
  }
  return lines.join('\n')
}
