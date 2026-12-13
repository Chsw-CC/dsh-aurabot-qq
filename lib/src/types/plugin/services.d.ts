import type { Target } from '../core/target.ts';
import type { ConversationLine } from '../../core/store/conversations.ts';
import type { TurnTool } from '../../core/llm/tool-turn.ts';
export interface RoomTimeline {
    enabled(): boolean;
    read(target: Target, selfId: string, persona: string): {
        room: string;
        busy: boolean;
        revision: number;
        arrival?: number;
        messages: ConversationLine[];
    };
    record(target: Target, selfId: string, persona: string, line: ConversationLine): Promise<boolean>;
}
import type { MemoryWhere, PersonaService } from '../../../packages/sdk/types/chat.js';
export type { MemoryWhere, PersonaService };
export interface RoomMemory {
    recall(where: MemoryWhere, query: string, limit: number): Promise<{
        id: string;
        text: string;
        changed: number;
    }[]>;
    remember(where: MemoryWhere, text: string): Promise<{
        ok: boolean;
        id: string;
    }>;
    tools(where: MemoryWhere): TurnTool[];
}
