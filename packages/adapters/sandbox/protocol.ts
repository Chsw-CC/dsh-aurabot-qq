import type { Element } from '../../../src/types/core/element.ts'

export interface SandboxMessage {
  elements?: Element[]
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
  hasEarlier: boolean
  messages: SandboxMessage[]
}
