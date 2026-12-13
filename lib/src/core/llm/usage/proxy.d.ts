import type { ChatRequest } from './context.ts';
import { type RecordUsageOptions } from './usage.ts';
type Attribution = Omit<RecordUsageOptions, 'usage' | 'id' | 'at'>;
export declare function modelProxy(llm: any, source: Attribution, observeChat?: (request: ChatRequest) => void): {
    stream: (params: any) => AsyncGenerator<any, void, unknown>;
};
export declare function sessionStreamProxy(chatOfSession: (id: string) => string, parentOf?: (id: string) => string | undefined, observeChat?: (request: ChatRequest) => void): (options: any, next: any) => any;
type HttpAttribution = Pick<RecordUsageOptions, 'module' | 'provider' | 'model' | 'task' | 'id'>;
export declare function providerFetch(source: HttpAttribution, transport?: typeof fetch): typeof fetch;
export {};
