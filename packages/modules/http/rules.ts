export interface ProxyRule {
  plugin: string
  proxy: string
  enabled?: boolean
  moduleId?: string
  name?: string
  instanceOnly?: boolean
  inherit?: boolean
}

export function effectiveRule(rules: ProxyRule[], moduleId: string, instance: string) {
  const own = rules.find((row) => row.plugin === instance)
  if (own && !own.inherit) return own

  return rules.find((row) => row.plugin === moduleId && !row.instanceOnly && !row.inherit)
}

export function discoverRule(rules: ProxyRule[], moduleId: string, instance: string, name: string) {
  const row = rules.find((item) => item.plugin === instance)
  if (row) {
    if (row.moduleId === moduleId && row.name === name) return rules
    return rules.map((item) => (item === row ? { ...row, moduleId, name } : item))
  }
  return [
    ...rules,
    {
      plugin: instance,
      moduleId,
      name,
      proxy: '',
      enabled: false,
      instanceOnly: true,
      inherit: instance !== moduleId,
    },
  ]
}
