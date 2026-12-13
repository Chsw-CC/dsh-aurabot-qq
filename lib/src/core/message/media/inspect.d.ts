type ImageDimensions = {
    width: number;
    height: number;
    bytes: number;
};
export declare function stickerSizeOk({ width, height, bytes }: ImageDimensions, limits?: {
    maxSide?: number;
}): boolean;
export declare function imageSize(buf: any): {
    width: any;
    height: any;
};
export declare function gifFrameCount(buf: any): number;
export declare function gifFrames(buf: any): number;
export declare function mimeOf(buf: any): "application/octet-stream" | "image/png" | "image/gif" | "image/webp" | "image/jpeg";
export {};
