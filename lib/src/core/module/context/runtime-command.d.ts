export declare const Argv: {
    parse(source: string): {
        tokens: any[];
    };
};
export declare class RuntimeCommand {
    _aliases: Record<string, any>;
    _options: Record<string, any>;
    _examples: string[];
    private checks;
    private actions;
    parent?: RuntimeCommand;
    readonly name: string;
    readonly config: any;
    private declaration;
    private ctx;
    constructor(name: string, declaration: string, config: any, ctx: any);
    alias(...names: string[]): this;
    usage(text: string): this;
    option(name: string, syntax: string, config?: any): this;
    example(text: string): this;
    check(fn: Function, append?: boolean): this;
    before(fn: Function, append?: boolean): this;
    action(fn: Function, prepend?: boolean): this;
    shortcut(pattern: any, options?: any): this;
    parse(argv: any): any;
    execute(argv: any): Promise<any>;
    dispose(): void;
}
