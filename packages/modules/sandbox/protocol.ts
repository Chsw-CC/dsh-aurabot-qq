export interface SandboxMessage {
  id: string
  at: number
  channelId: string
  channelName: string
  kind: 'private' | 'group'
  userId: string
  userName: string
  content: string
  rich?: boolean
  direction: 'in' | 'out'
}

export interface SandboxSnapshot {
  url: string
  self: { id: string; name: string }
  user: { id: string; name: string }
  messages: SandboxMessage[]
}
