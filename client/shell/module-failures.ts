type Status = {
  id: string
  name?: string
  key?: string
  enabled?: boolean
  error?: string
  errors?: { label: string; message: string }[]
  serviceState?: string
  serviceError?: string
  instances?: Status[]
}

export function moduleFailures(modules: Status[]) {
  const failures = new Map<string, string>()
  for (const mod of modules) {
    if (!mod || mod.enabled === false) continue
    for (const row of [mod, ...(mod.instances || [])]) {
      if (row.enabled === false) continue
      const recent = row.errors?.[0]
      const reason = row.error || (row.serviceState === 'failed' && (row.serviceError || '服务检测失败')) ||
        (recent?.message && (recent.label + '出错，' + recent.message))
      if (!reason) continue
      const label = (mod.name || mod.id) + (row === mod ? '' : ' · ' + row.id)
      const hint = /Cannot find module .*public-api\.[jt]s/i.test(reason)
        ? '请完全退出 DSH（含托盘）后重新启动。' : ''
      failures.set(row.key || (row === mod ? mod.id : mod.id + '@' + row.id), label + '：' + hint + reason)
    }
  }
  return failures
}
