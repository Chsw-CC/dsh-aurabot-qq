import { type Crop } from './resize.ts';
type ImagePolicy = {
    slices: number;
    side: number;
    ffmpegPath: string;
    grid?: (data: Buffer) => Promise<{
        buffer: Buffer;
        selectedIndices: number[];
        totalFrames: number;
        rows: number;
        cols: number;
    }>;
    run: <T>(job: () => Promise<T>) => Promise<T>;
};
type PreviewOptions = {
    slots: number;
    maxBytes: number;
    maxPixels: number;
    budgetPixels?: number;
    budgetBytes?: number;
    maxSide: number;
    ffmpegPath?: string;
    forceJpeg?: boolean;
    maxInputPixels?: number;
    log?: {
        debug?: (...args: any[]) => void;
    };
};
export type Preview = {
    bytes: Buffer;
    note?: string;
};
export declare function registerImagePolicy(host: object, read: () => ImagePolicy): () => void;
export declare function previewLimits(attachments: any): {
    maxBytes: number;
    maxPixels: number;
    maxSide: number;
    totalBytes: number;
    totalPixels: number;
    count: number;
};
export declare function regions(width: number, height: number, side: number, slots: number): Crop[];
export declare function modelPreviews(host: object, source: Buffer, options: PreviewOptions): Promise<Preview[]>;
export {};
