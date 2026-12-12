import type { Target } from '../core/target.ts'
import type { ConversationLine } from '../../core/store/conversations.ts'
import type { TurnTool } from '../../core/llm/tool-turn.ts'

export interface RoomTimeline {
  enabled(): boolean
  read(
    target: Target,
    selfId: string,
    persona: string,
  ): {
    room: string
    busy: boolean
    revision: number
    arrival?: number
    messages: ConversationLine[]
  }
  record(target: Target, selfId: string, persona: string, line: ConversationLine): Promise<boolean>
}

export interface MemoryWhere {
  room: string
  persona: string
  user: string
}

export interface RoomMemory {
  recall(
    where: MemoryWhere,
    query: string,
    limit: number,
  ): Promise<{ id: string; text: string; changed: number }[]>
  remember(where: MemoryWhere, text: string): Promise<{ ok: boolean; id: string }>
  tools(where: MemoryWhere): TurnTool[]
}

export interface PersonaService {
  current(target?: Target): { id: string; name: string; body: string }
}
