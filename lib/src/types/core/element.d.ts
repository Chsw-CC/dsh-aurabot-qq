export interface Element {
    type: string;
    attrs: Record<string, any>;
    children?: Element[];
}
export type ElementSource = string | Element | Element[] | null | undefined;
export type Selector = string | ((element: Element) => boolean);
export interface ElementFactory {
    (type: string, attrs?: Record<string, any>, children?: Element[]): Element;
    text(content: string): Element;
    at(id: string | number, name?: string): Element;
    image(url: string, extra?: Record<string, any>): Element;
    voice(url: string, extra?: Record<string, any>): Element;
    video(url: string, extra?: Record<string, any>): Element;
    file(url: string, name?: string): Element;
    face(id: string | number): Element;
    quote(id: string | number): Element;
    forward(idOrChildren: string | number | Element[]): Element;
    parse(source: string): Element[];
    stringify(source: ElementSource): string;
    select(source: ElementSource, selector: Selector): Element[];
    normalize(source: ElementSource): Element[];
    degrade(source: ElementSource, supports: (capability: import('../adapter/bot.ts').Capability) => boolean): Element[];
    isElement(value: unknown): value is Element;
}
