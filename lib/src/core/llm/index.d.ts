import { type ToolTurn } from './tool-turn.ts';
import type { ChatRequest } from './usage/context.ts';
type ModelReasoningOptions = Partial<Record<'refresh', any>>;
export declare function defaultModel(dsh: any, cfg: any): {
    provider: any;
    model: any;
};
export declare function clearVisionCache(): void;
export declare function modelVision(dsh: any, provider: any, model: any): Promise<any>;
export declare function canSeeImages(dsh: any, cfg: any, target?: any): Promise<any>;
export declare function clearReasoningCache(): void;
export declare function modelReasoning(dsh: any, provider: any, model: any, { refresh }?: ModelReasoningOptions): Promise<any>;
export declare function pickReasoningEffort(dsh: any, provider: any, model: any, want: any): Promise<any>;
export declare const lastEmptyInfo: () => string;
export interface LlmParams {
    signal?: AbortSignal;
    provider: string;
    model: string;
    system: string;
    messages: unknown[];
    maxTokens: number;
    sessionId: string;
    temperature?: number;
    reasoningEffort?: string;
}
export interface AskModelHistoryItem {
    role: 'user' | 'assistant';
    text: string;
}
export interface AskModelOptions {
    signal?: AbortSignal;
    observeChat?: (request: ChatRequest) => void;
    turn?: ToolTurn;
    system?: string;
    text: string;
    history?: AskModelHistoryItem[];
    images?: Array<{
        data: string;
        mediaType: string;
    }>;
    maxTokens?: number;
    temperature?: number;
    reasoningEffort?: string;
    cfg?: unknown;
    model?: {
        provider: string;
        model: string;
    };
    module?: string;
    usageTask?: string;
    sessionId?: string;
}
export declare function askModel(dsh: any, o: AskModelOptions): Promise<string>;
export {};
