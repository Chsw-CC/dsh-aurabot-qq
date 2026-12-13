export type ModelPart = {
    type: string;
    text?: string;
    name?: string;
    data?: string | Buffer;
    mediaType?: string;
    attachment?: unknown;
};
export type AdmissionOptions = {
    config?: {
        media?: {
            maxImages?: number;
        };
        local?: {
            ffmpegPath?: string;
        };
    };
    log?: {
        warn?: (...args: any[]) => void;
        debug?: (...args: any[]) => void;
    };
    signal?: AbortSignal;
};
export declare function admitModelImages(host: any, content: ModelPart[], { config, log, signal }?: AdmissionOptions): Promise<{
    blocks: ModelPart[];
    origins: number[];
}>;
