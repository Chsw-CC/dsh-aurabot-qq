import type { ToolCounts } from '../../module/kernel/chat-tools.ts';
interface RequestTool {
    name: string;
    description?: string;
    parameters?: unknown;
}
export interface ChatRequest {
    sessionId?: string;
    tools?: readonly RequestTool[];
    messages?: readonly unknown[];
    system?: string;
}
export declare function estimateText(text: string): number;
export declare function estimateDefinition({ name, description, parameters }: RequestTool): number;
export declare function createContextUsage(registeredNames: () => Iterable<string>, toolCounts?: (sessionId: string) => ToolCounts | undefined): {
    observe(request: ChatRequest): void;
    latest: () => {
        toolTokens: number;
        systemTokens: number;
        messageTokens: number;
        inputTokens: number;
        toolShare: number;
        eligible?: number;
        resident?: number;
        deferred?: number;
        loaded?: number;
        summaryTokens?: number;
        savedTokens?: number;
        at: number;
        registered: number;
        available: number;
    };
};
export {};
