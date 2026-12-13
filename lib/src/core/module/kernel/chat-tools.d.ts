export declare const loaderName: string;
interface Options {
    turn: symbol;
    refresh?: () => void;
    current?: () => boolean;
}
export interface ToolCounts {
    eligible: number;
    resident: number;
    deferred: number;
    loaded: number;
    summaryTokens: number;
    savedTokens: number;
}
export declare function createChatTools(getConfig: any, collect: any, note: any): {
    chatTools: (where: any, native?: boolean, options?: Options) => any[];
    toolCounts: (sid: string) => ToolCounts;
};
export {};
