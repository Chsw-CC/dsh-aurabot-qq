export declare function cleanText(text: unknown): string;
export declare const clipText: (text: unknown, n: number) => string;
export declare function isBlank(text: unknown): boolean;
export declare const cleanContent: <T extends {
    type?: string;
    text?: string;
}>(content: T[]) => T[];
