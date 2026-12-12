import type { Target, TargetType } from '../types/core/target.ts'

export interface PersonaTarget {
  platform: string
  botId?: string
  type?: TargetType | 'user'
  id?: string
}
export interface PersonaBinding extends PersonaTarget {
  persona: string
}

export function bindingKey(scope: PersonaTarget): string {
  return JSON.stringify([scope.platform, scope.botId || '', scope.type || '', scope.id || ''])
}

export function boundPersona(
  cfg: { persona?: { current?: string; bindings?: PersonaBinding[] } },
  target: Target,
  senderId = target.type === 'private' ? target.id : '',
): string {
  const bindings = cfg.persona?.bindings || []
  const priority = (row: PersonaBinding) =>
    (row.type === 'user' ? 2 : row.id ? 4 : 0) + (row.botId ? 1 : 0)
  let best: PersonaBinding | undefined
  for (const row of bindings) {
    if (row.platform !== target.platform || (row.botId && row.botId !== target.botId)) continue
    if (row.type === 'user') {
      if (row.id !== senderId) continue
    } else if (row.id && (row.type !== target.type || row.id !== target.id)) continue
    if (!best || priority(row) > priority(best)) best = row
  }
  return best?.persona || cfg.persona?.current || ''
}
