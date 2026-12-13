import { DynamicSchemas } from './dynamic-schema.ts';
import { RuntimeCommand } from './runtime-command.ts';
import { Schema } from '../../config/shape/schema.ts';
export { Argv } from './runtime-command.ts';
declare const CordisContext: any;
export declare class Context extends CordisContext {
    static expose: symbol;
    baseDir: string;
    options: {};
    filter: (_session: any) => boolean;
    dynamicSchemas: DynamicSchemas;
    schema: typeof Schema;
    permissions: {
        test: (names: string[], session: any) => Promise<boolean>;
    };
    satori: {};
    $processor: {
        _matchers: Set<any>;
    };
    $commander: {
        _commandList: Set<RuntimeCommand>;
        get: (name: string) => RuntimeCommand;
    };
    model: {
        tables: {};
        extend(name: string, fields: object, config?: object): void;
    };
    private started;
    lifecycle: {
        flush: () => Promise<void>;
    };
    constructor();
    get scope(): any;
    before(name: string, callback: Function): any;
    chain(name: string, value: unknown, ...rest: unknown[]): unknown;
    get app(): any;
    start(): Promise<void>;
    stop(): Promise<void>;
    collect(label: string, cleanup: Function): any;
    on(name: string, callback: Function, options?: any): any;
    get(name: string): any;
    set(name: string, value: any): any;
    component(name: string, render: Function): any;
    logger(_name: string): Console;
    get timer(): {
        setTimeout: (fn: () => void, ms: number) => any;
        setInterval: (fn: () => void, ms: number) => any;
    };
    sleep(ms: number): Promise<void>;
    throttle(fn: Function, ms: number): (...args: any[]) => any;
    any(): any;
    never(): any;
    intersect(arg: any): any;
    exclude(arg: any): any;
    union(arg: any): any;
    private by;
    platform(...ids: string[]): any;
    self(...ids: string[]): any;
    user(...ids: string[]): any;
    guild(...ids: string[]): any;
    channel(...ids: string[]): any;
    private(...ids: string[]): any;
    command(def: string, _description?: string, config?: {}): RuntimeCommand;
}
