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
    user: IdentityRecord & { channelId: string[] }
    channel: IdentityRecord & { assignee: string; flag: number }
  }
}
