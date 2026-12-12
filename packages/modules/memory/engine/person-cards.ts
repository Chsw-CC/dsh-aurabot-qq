import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { affinityLabel, clampAffinity, DEFAULT_AFFINITY, type AffinityEvent } from './affinity.ts'

export interface PersonCardData {
  id: string
  name?: string
  alias?: string
  birthday?: string
  tags?: string[]
  text?: string
  style?: string
  persona?: string
  handle?: string
  affinity?: number
  affinityEvents?: AffinityEvent[]
  noMemory?: boolean
  relations?: Array<{ text?: string; at?: number }>
  notes?: Array<{ text?: string; displayText?: string; saidAt?: number; at?: number }>
  updatedAt?: number
}

export function safeCardFileName(id: string): string {
  const cleaned = String(id || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 80)
  return (cleaned || 'unknown') + '.md'
}

export function personCardPath(cardsDir: string, id: string): string {
  return join(cardsDir, safeCardFileName(id))
}

function yamlStr(value: unknown): string {
  const s = String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
  return JSON.stringify(s)
}

function formatIso(ts?: number): string {
  const n = Number(ts)
  if (!Number.isFinite(n) || n <= 0) return new Date().toISOString()
  return new Date(n).toISOString()
}

function formatRowTime(ts?: number): string {
  const n = Number(ts)
  if (!Number.isFinite(n) || n <= 0) return '-'
  const d = new Date(n)
  const pad = (v: number) => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function escapeCell(text: unknown): string {
  return String(text ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim()
}

export function renderPersonCardMarkdown(data: PersonCardData): string {
  const id = String(data.id || '').trim()
  const name = String(data.name || '').trim()
  const alias = String(data.alias || '').trim()
  const birthday = String(data.birthday || '')
  const displayName = alias || name || id
  const tags = Array.isArray(data.tags)
    ? data.tags.map((t) => String(t).trim()).filter(Boolean)
    : []
  const score = clampAffinity(data.affinity, DEFAULT_AFFINITY)
  const label = affinityLabel(score)
  const events = Array.isArray(data.affinityEvents) ? data.affinityEvents.slice(-50).reverse() : []
  const relations = Array.isArray(data.relations) ? data.relations.slice(-20) : []
  const notes = Array.isArray(data.notes) ? data.notes.slice(0, 30) : []

  const frontMatter = [
    '---',
    `id: ${yamlStr(id)}`,
    `name: ${yamlStr(name)}`,
    'birthday: ' + yamlStr(birthday),
    `alias: ${yamlStr(alias)}`,
    `tags: [${tags.map(yamlStr).join(', ')}]`,
    `affinity: ${score}`,
    `affinityLabel: ${yamlStr(label)}`,
    `noMemory: ${Boolean(data.noMemory)}`,
    `updatedAt: ${yamlStr(formatIso(data.updatedAt))}`,
    '---',
  ].join('\n')

  const sections: string[] = [
    frontMatter,
    '',
    `# ${displayName}${displayName !== id ? ` (${id})` : ''}`,
  ]

  sections.push('', '## 整体印象', '', String(data.text || '').trim() || '（暂无整体印象）')

  const traits: string[] = []
  if (birthday) traits.push('- 生日：' + birthday)
  if (alias) traits.push(`- 称呼：${alias}`)
  if (data.style) traits.push(`- 说话方式：${String(data.style).trim()}`)
  if (data.persona) traits.push(`- 性格：${String(data.persona).trim()}`)
  if (data.handle) traits.push(`- 怎么相处：${String(data.handle).trim()}`)
  sections.push('', '## 性格与相处', '', traits.length ? traits.join('\n') : '（暂无记录）')

  const affinityLines = [`当前好感度：**${score}**（${label}，范围 -100 ~ 100，默认 60）`]
  if (events.length) {
    affinityLines.push(
      '',
      '| 时间 | 变化 | 数值 | 原因 |',
      '| --- | --- | --- | --- |',
      ...events.map((ev) => {
        const deltaText = ev.delta > 0 ? `+${ev.delta}` : String(ev.delta)
        return `| ${formatRowTime(ev.at)} | ${deltaText} | ${ev.from} → ${ev.to} | ${escapeCell(ev.reason || '-')} |`
      }),
    )
  } else {
    affinityLines.push('', '（暂无好感度变化记录）')
  }
  sections.push('', '## 好感度变化记录', '', affinityLines.join('\n'))

  if (relations.length) {
    sections.push(
      '',
      '## 人物关系',
      '',
      ...relations.map((r) => `- ${String(r.text || '').trim()}`),
    )
  }

  if (notes.length) {
    sections.push(
      '',
      '## 相关记忆摘要',
      '',
      ...notes.map(
        (m) =>
          `- [${formatRowTime(m.saidAt || m.at)}] ${String(m.displayText || m.text || '').trim()}`,
      ),
    )
  }

  return sections.join('\n') + '\n'
}

export function syncPersonCard(
  cardsDir: string | undefined | null,
  id: string,
  data: PersonCardData,
): string | null {
  if (!cardsDir || !id) return null
  mkdirSync(cardsDir, { recursive: true })
  const file = personCardPath(cardsDir, id)
  writeFileSync(file, renderPersonCardMarkdown({ ...data, id }), 'utf8')
  return file
}

export function removePersonCard(cardsDir: string | undefined | null, id: string): boolean {
  if (!cardsDir || !id) return false
  const file = personCardPath(cardsDir, id)
  if (!existsSync(file)) return false
  unlinkSync(file)
  return true
}
