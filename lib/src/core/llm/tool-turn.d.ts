import type { LlmParams } from './index.ts';
export interface TurnTool {
    name: string;
    legacyTools?: TurnTool[];
    description: string;
    parameters: {
        type: 'object';
        properties?: Record<string, unknown>;
        required?: string[];
    };
    execute(args: Record<string, unknown>): unknown;
}
export declare function resolveTurnTool<T extends {
    name: string;
    legacyTools?: T[];
}>(tools: T[], name: string): T | undefined;
export interface ToolTurn {
    available(): TurnTool[];
    active(): boolean;
    beforeTool?(): boolean;
}
interface Block {
    type: string;
    [key: string]: unknown;
}
interface Chunk {
    type: string;
    block?: Block;
    index?: number;
    text?: string;
    usage?: unknown;
    reason?: {
        kind: string;
        failure?: {
            message?: string;
        };
    };
    replayState?: unknown;
}
interface Stream {
    stream(request: LlmParams & {
        tools: Omit<TurnTool, 'execute'>[];
    }): AsyncIterable<Chunk>;
}
export declare function runToolTurn(llm: Stream, base: LlmParams, turn: ToolTurn): Promise<string>;
export {};
