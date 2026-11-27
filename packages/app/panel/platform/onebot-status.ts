import type { createOneBotConnection } from '../../../adapters/qq/onebot-v11/src/connection.ts'
import type { createWarmup } from '../../../adapters/qq/onebot-v11/src/warmup.ts'

export const defaultOneBotId = 'adapter-qq-onebot-v11'
type Connection = ReturnType<typeof createOneBotConnection>

export function oneBotStatus(services: { get<T>(name: string): T | undefined }, id = defaultOneBotId) {
  const connection = () => services.get<Connection>('onebot/' + id)
  const warmup = () => services.get<ReturnType<typeof createWarmup>>('onebot-warmup/' + id)
  return {
    get state() { return connection()?.client.state ?? 'stopped' },
    get verified() { return connection()?.verified ?? false },
    get login() { return connection()?.login ?? { uin: '', nickname: '', at: 0 } },
    get wrongAccount() { return connection()?.wrongAccount ?? '' },
    warmup: () => warmup()?.snapshot() ?? { since: 0, phase: '', label: '' },
  }
}
