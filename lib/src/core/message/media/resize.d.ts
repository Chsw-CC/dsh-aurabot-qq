import { findFfmpeg } from '../../runtime/executable.ts';
export { findFfmpeg };
export type Crop = {
    left: number;
    top: number;
    width: number;
    height: number;
};
type ShrinkImageOptions = {
    timeoutMs?: number;
    crop?: Crop;
};
type Importer = (specifier: string) => Promise<{
    default?: unknown;
} | undefined>;
export interface FindSharpOptions {
    resourcesPath?: string;
    importer?: Importer;
}
export declare function findSharp({ resourcesPath, importer, }?: FindSharpOptions): Promise<unknown>;
export declare function shrinkWithSharp(sharp: any, buf: any, maxSide: any, crop?: Crop): Promise<Buffer<ArrayBufferLike>>;
export declare function shrinkImage(buf: any, maxSide: any, ffmpeg: any, { timeoutMs, crop }?: ShrinkImageOptions): Promise<any>;
