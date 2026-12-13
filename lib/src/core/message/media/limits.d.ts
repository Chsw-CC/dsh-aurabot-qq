export declare const defaultMediaLimits: {
    maxImages: number;
};
export declare function mediaLimits(value?: Partial<typeof defaultMediaLimits>): {
    maxImages: number;
};
export declare function fileLimitBytes(config: {
    files?: {
        maxMB?: number;
    };
}): number;
