import type { Element } from '../../../types/core/element.ts';
export declare function decodeEntities(value: string): string;
export declare function parse(source: string, accept?: (type: string) => boolean): Element[];
export declare function discardedElementRanges(source: string, accept?: (type: string) => boolean): {
    start: number;
    end: number;
}[];
export interface MessageRange {
    start: number;
    contentStart: number;
    contentEnd: number;
    end: number;
}
export declare function messageRanges(source: string): MessageRange[];
