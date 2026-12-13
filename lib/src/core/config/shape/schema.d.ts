import Schemastery from '@deepseek-ai/schemastery';
export type FieldType = 'text' | 'textarea' | 'number' | 'boolean' | 'select' | 'password' | 'object' | 'array' | 'date' | 'path' | 'dict' | 'tuple' | 'bitset' | 'variant' | 'constant';
export interface DynamicOptions {
    refresh?: string;
    dependencies?: string[];
    allowCustom?: boolean;
}
export interface PathOptions {
    filters?: string[];
    allowCreate?: boolean;
}
export interface SettingsField {
    dynamic?: DynamicOptions & {
        source: string;
    };
    key: string;
    label?: string;
    type: FieldType;
    role?: string;
    collapsed?: boolean;
    disabled?: boolean;
    path?: PathOptions;
    branches?: SettingsField[];
    when?: Record<string, unknown>;
    section?: string;
    literal?: unknown;
    flags?: Record<string, number>;
    rows?: [number, number];
    default?: unknown;
    hint?: string;
    min?: number;
    max?: number;
    step?: number;
    options?: Array<{
        value: string | number | boolean;
        label: string;
        disabled?: boolean;
    }>;
    fields?: SettingsField[];
    item?: SettingsField;
    required?: boolean;
    visibleWhen?: string;
    requiredUnless?: string[];
    hidden?: boolean;
    deprecated?: boolean;
    experimental?: boolean;
}
export interface ValidateResult<T> {
    ok: boolean;
    value?: T;
    error?: string;
}
export interface SwitchValue<T> {
    $switch: {
        branches: Array<{
            case: {
                $eq: [{
                    $: string;
                }, string | number | boolean];
            };
            then: T;
        }>;
        default: T;
    };
}
export type PathChecker = (path: string, options: PathOptions) => void;
export type AnySchema<S = any, T = any> = Schemastery<S, T, any>;
declare global {
    namespace Schemastery {
        interface Meta<T = any> {
            title?: string;
            visibleWhen?: string;
            requiredUnless?: string[];
            path?: PathOptions;
            dynamic?: DynamicOptions & {
                source: string;
            };
        }
        interface Static {
            path(options?: PathOptions): Schemastery<string>;
            dynamic<T extends string | number | boolean = string>(name: string, options?: DynamicOptions): Schemastery<T>;
            computed<X>(inner: X): Schemastery<Schemastery.TypeS<X> | SwitchValue<Schemastery.TypeS<X>>, Schemastery.TypeT<X> | SwitchValue<Schemastery.TypeT<X>>>;
        }
    }
    interface Schemastery<S = any, T = S, Mode extends 'plain' | 'defined' | 'volatile' | 'volatile-defined' = 'plain'> {
        title(label: string): Schemastery<S, T, Mode>;
        visibleWhen(key: string): Schemastery<S, T, Mode>;
        requiredUnless(...keys: string[]): Schemastery<S, T, Mode>;
    }
}
export declare const Schema: typeof Schemastery;
export type SchemaNode<T = unknown> = Schemastery<any, T, any>;
export declare function resolveComputed<T>(value: T | SwitchValue<T>, session: object): T;
export declare function isSchema(value: unknown): value is AnySchema;
export declare function schemaDefaultValue(schema: AnySchema): unknown;
export declare function schemaDefaults(schema: AnySchema): Record<string, unknown>;
export declare function schemaToSettings(schema: AnySchema, prefix?: string): SettingsField[];
export declare function schemaToField(schema: AnySchema, key: string): SettingsField;
export declare function schemaToJSONSchema(schema: AnySchema): Record<string, any>;
export declare function validateSchema<T = unknown>(schema: AnySchema, input: unknown, checkPath?: PathChecker, mode?: 'complete' | 'draft'): ValidateResult<T>;
export declare function validPickerPath(value: string): boolean;
export declare function validAbsoluteLocalPath(value: string): boolean;
