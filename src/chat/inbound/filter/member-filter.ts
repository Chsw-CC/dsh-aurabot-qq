import { isChatId as id, isChannelId } from '../../../core/bot/id.ts'
// 群消息入口过滤；纯配置判断，不联网、不创建计时器。

/** 一条「不回应」规则：在哪些群里不理这个人。 */
export interface MemberFilterRule {
  userId: string
  scope: 'all' | 'groups'
  groups: string[]
}

/** memberFilter 配置段的归一化结果。 */
export interface MemberFilterConfig {
  enabled: boolean
  rules: MemberFilterRule[]
}

/** 归一化时的宽松入参：配置文件里可能是任意形状。 */
interface RawMemberFilter {
  enabled?: unknown
  rules?: unknown
}

export function normalizeMemberFilter (value: RawMemberFilter | null | undefined): MemberFilterConfig {
  // 无效文件配置不会变成「所有群」；面板另行严格拒绝无效输入。
  const seen = new Set<string>()
  const rules: MemberFilterRule[] = []
  for (const r of Array.isArray(value?.rules) ? value.rules as MemberFilterRule[] : []) {
    if (!r || !id(r.userId) || seen.has(r.userId) || !['all', 'groups'].includes(r.scope) || !Array.isArray(r.groups) || !r.groups.every(isChannelId)) continue
    seen.add(r.userId)
    rules.push({ userId: r.userId, scope: r.scope, groups: [...new Set(r.groups)].slice(0, 100) })
    if (rules.length === 100) break
  }
  return { enabled: value?.enabled !== false, rules }
}
