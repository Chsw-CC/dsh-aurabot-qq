import { createHash } from 'node:crypto'
import type { AurabotConfig } from './shape/defaults.ts'

type OwnerConfig = Partial<Pick<AurabotConfig, 'owners' | 'ownerAuthorization'>>

export function ownerScopeHash(cfg: OwnerConfig): string {
  if (!cfg.owners?.length) return ''
  const scopes = cfg.owners
    .map(({ platform, botId, userId }) => JSON.stringify([platform, botId ?? null, userId]))
    .sort()
  return createHash('sha256').update(JSON.stringify(scopes)).digest('hex')
}

export function ownerAuthorizationRevision(cfg: OwnerConfig): string {
  const binding = cfg.ownerAuthorization
  return binding?.scopeHash &&
    binding.scopeHash === ownerScopeHash(cfg) &&
    typeof binding.revision === 'string' &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(binding.revision)
    ? binding.revision
    : ''
}
