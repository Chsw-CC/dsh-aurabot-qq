/** Bot-scoped identity rows exposed through Minato's built-in tables. */
export interface IdentityRecord {
  platform: string
  botId: string
  kind: string
  id: string
  name: string
  nickname: string
  auth: number
  seen: number
}
declare module 'minato' {
  interface Tables {
    user: IdentityRecord
    channel: IdentityRecord & { assignee: string; flag: number }
  }
}
