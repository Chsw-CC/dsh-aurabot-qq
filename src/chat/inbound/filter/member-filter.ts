import { isChatId as id, isChannelId } from '../../../core/bot/id.ts'

export interface MemberFilterRule {
  userId: string
  scope: 'all' | 'groups'
  groups: string[]
}

export interface MemberFilterConfig {
  enabled: boolean
  rules: MemberFilterRule[]
}

interface RawMemberFilter {
  enabled?: unknown
  rules?: unknown
}

export function normalizeMemberFilter(
  value: RawMemberFilter | null | undefined,
): MemberFilterConfig {
  const seen = new Set<string>()
  const rules: MemberFilterRule[] = []
  for (const r of Array.isArray(value?.rules) ? (value.rules as MemberFilterRule[]) : []) {
    if (
      !r ||
      !id(r.userId) ||
      seen.has(r.userId) ||
      !['all', 'groups'].includes(r.scope) ||
      !Array.isArray(r.groups) ||
      !r.groups.every(isChannelId)
    )
      continue
    seen.add(r.userId)
    rules.push({ userId: r.userId, scope: r.scope, groups: [...new Set(r.groups)].slice(0, 100) })
    if (rules.length === 100) break
  }
  return { enabled: value?.enabled !== false, rules }
}
