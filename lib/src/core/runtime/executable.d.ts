export declare function executable(file: string): boolean;
interface SearchOptions {
    platform?: NodeJS.Platform;
    pathEnv?: string;
    exists?: (file: string) => boolean;
}
export declare const managedFfmpeg: () => string;
export declare function findFfmpeg(configured?: string, { platform, pathEnv, exists, }?: SearchOptions): string;
export {};
