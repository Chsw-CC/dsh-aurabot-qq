export interface IdentityRecord {
  platform: string
  botId: string
  kind: string
  id: string
  name: string
  nickname: string
  seen: number
}
declare module 'minato' {
  interface Tables {
    user: IdentityRecord & { auth: number; channelId: string[] }
    channel: IdentityRecord & { assignee: string; flag: number }
  }
}
