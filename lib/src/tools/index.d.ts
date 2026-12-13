export interface JsonSchemaProp {
    type?: 'string' | 'integer' | 'number' | 'boolean' | 'array' | 'object';
    description?: string;
    items?: JsonSchemaProp;
    enum?: string[];
    [key: string]: unknown;
}
export type ToolArgs = Record<string, unknown>;
export type ToolExec = unknown;
export interface ToolContentBlock {
    type: string;
    text?: string;
    [key: string]: unknown;
}
export type ToolResult = unknown;
export interface DefineToolOptions {
    always?: boolean;
    outputSchema?: Record<string, unknown>;
    name: string;
    description: string;
    properties?: Record<string, JsonSchemaProp>;
    required?: string[];
    execute: (args: ToolArgs, exec?: ToolExec) => ToolResult | Promise<ToolResult>;
    render?: (args: ToolArgs, value: ToolResult) => ToolContentBlock[];
    slow?: string;
}
export declare const AURA_TOOL_PREFIX = "aura-tool-";
export declare function withAuraToolPrefix(name: string): string;
export declare function stripAuraToolPrefix(name: string): string;
export declare function toolResultSchema(fields?: Record<string, JsonSchemaProp>): {
    type: string;
    additionalProperties: boolean;
    properties: {
        ok: {
            type: string;
            description: string;
        };
        message: {
            type: string;
            description: string;
        };
    };
};
export interface ToolDefinition {
    always?: boolean;
    name: string;
    description: string;
    slow?: string;
    parameters: {
        type: 'object';
        properties: Record<string, JsonSchemaProp>;
        required: string[];
        additionalProperties: false;
    };
    output: {
        schema: Record<string, unknown>;
        render: (args: ToolArgs, value: ToolResult) => ToolContentBlock[];
    };
    execute: (args?: ToolArgs, exec?: ToolExec) => Promise<ToolResult>;
}
export declare function defineTool({ name, description, properties, required, execute, render, slow, always, outputSchema, }: DefineToolOptions): ToolDefinition;
export declare const str: (description: string) => JsonSchemaProp;
export declare const int: (description: string) => JsonSchemaProp;
export declare const bool: (description: string) => JsonSchemaProp;
