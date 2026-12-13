export type PluginFilterField = 'isDirect' | 'userId' | 'guildId' | 'channelId' | 'selfId' | 'platform' | 'authority';
export type PluginFilterOp = 'eq' | 'neq' | 'in' | 'notIn' | 'gte' | 'lte' | 'contains';
export interface PluginFilterRule {
    field: PluginFilterField;
    op: PluginFilterOp;
    value: string | boolean | number | string[];
}
export interface PluginFilterGroup {
    mode: 'and' | 'or';
    rules: PluginFilterRule[];
}
export interface PluginFilterConfig {
    prompt?: string;
    expression?: string;
    mode?: 'and' | 'or';
    groups?: PluginFilterGroup[];
}
type FilterNode = {
    kind: 'literal';
    value: string | number | boolean;
} | {
    kind: 'array';
    items: FilterNode[];
} | {
    kind: 'field';
    field: PluginFilterField;
} | {
    kind: 'unary';
    op: '!';
    arg: FilterNode;
} | {
    kind: 'binary';
    op: string;
    left: FilterNode;
    right: FilterNode;
} | {
    kind: 'call';
    target: FilterNode;
    method: string;
    arg: FilterNode;
};
export declare function extractFilterExpression(raw: string): string;
export declare function parseFilterExpression(raw: string): FilterNode;
export declare function validateFilterExpression(raw: string): {
    ok: true;
    expression: string;
} | {
    ok: false;
    error: string;
};
export declare function evalFilterExpression(expression: string, session: unknown): boolean;
export declare function normalizePluginFilter(raw: unknown): PluginFilterConfig | undefined;
export declare function normalizePluginFilters(raw: unknown): Record<string, PluginFilterConfig>;
export declare function matchesPluginFilter(config: PluginFilterConfig | undefined, session: unknown): boolean;
export {};
