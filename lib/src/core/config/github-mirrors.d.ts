export declare const GITHUB_MIRRORS: {
    id: string;
    label: string;
    base: string;
}[];
export interface GithubMirrorOptions {
    proxyEnabled?: boolean;
    proxies?: string[];
}
export declare function proxyOptions(settings?: GithubMirrorOptions): {
    proxyEnabled: boolean;
    proxies: string[];
};
