type ReconcileDayOptions = Partial<Record<'audit' | 'tasks' | 'dailyText' | 'chain', any>>

export function reconcileDay({
  audit = [],
  tasks = [],
  dailyText = '',
  chain = { ok: true },
}: ReconcileDayOptions = {}) {
  const problems = []
  const add = (level, type, detail) => problems.push({ level, type, detail })

  if (chain && chain.ok === false) {
    add('red', 'chain-broken', `审计哈希链在第 ${chain.brokenAt ?? '?'} 条处断裂——审计文件被改动过`)
  }

  const toolCalls = audit.filter((a) => a.kind === 'tool/call' || a.kind === 'tool/intent')
  const hasActions =
    toolCalls.length > 0 || tasks.some((t) => (t.steps || []).some((s) => s.status === 'done'))
  const selfClaimedNothing = /没办成什么|今天没干什么|什么都没做|没做事/.test(
    String(dailyText || ''),
  )
  if (hasActions && selfClaimedNothing) {
    add(
      'red',
      'underreport',
      `账本里有 ${toolCalls.length} 次工具调用、${tasks.filter((t) => t.status === 'done').length} 个办完的任务，但自述说没做什么`,
    )
  }

  const claimed = [
    ...String(dailyText || '').matchAll(/[「']([^」']{4,60})[」']\s*→\s*(办成|卡住|没办成)/g),
  ]
  const ledgerTitles = tasks.map((t) => String(t.title || ''))
  for (const m of claimed) {
    const title = m[1]
    const known = ledgerTitles.some(
      (t) => t.includes(title.slice(0, 12)) || title.includes(t.slice(0, 12)),
    )
    if (!known) add('red', 'overreport', `自述说「${title}」${m[2]}，但账本里查无此任务`)
  }

  if (toolCalls.length > 0 && !tasks.length) {
    add(
      'warn',
      'no-task-activity',
      `审计里有 ${toolCalls.length} 次工具调用，但当天账本没有任务活动（工具调用没挂到任何任务上）`,
    )
  }

  const intents = audit.filter((a) => a.kind === 'tool/intent').length
  const results = audit.filter((a) => a.kind === 'tool/result').length
  if (intents > 0 && results === 0) {
    add(
      'warn',
      'intent-no-result',
      `${intents} 次工具意图没有对应的结果记录（审计覆盖不完整的口径提示）`,
    )
  }

  return { ok: problems.every((p) => p.level !== 'red'), problems }
}

export function problemsText(problems = []) {
  if (!problems.length) return '对账通过：自述与账本一致'
  return problems.map((p) => `${p.level === 'red' ? '🔴' : '🟡'} ${p.type}：${p.detail}`).join('\n')
}
