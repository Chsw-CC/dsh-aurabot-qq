export interface RequestOptions extends RequestInit {
    baseURL?: string;
    params?: Record<string, unknown>;
    data?: unknown;
    timeout?: number;
    responseType?: 'json' | 'text' | 'arraybuffer' | 'blob' | 'stream' | 'formdata';
    validateStatus?: (status: number) => boolean;
}
export interface HttpResult<T> {
    data: T;
    url: string;
    status: number;
    statusText: string;
    headers: Headers;
}
export interface PluginHttp {
    <T = unknown>(url: string | URL, config?: RequestOptions): Promise<HttpResult<T>>;
    <T = unknown>(method: string, url: string | URL, config?: RequestOptions): Promise<HttpResult<T>>;
    get<T = unknown>(url: string | URL, config?: RequestOptions): Promise<T>;
    delete<T = unknown>(url: string | URL, config?: RequestOptions): Promise<T>;
    head(url: string | URL, config?: RequestOptions): Promise<Headers>;
    post<T = unknown>(url: string | URL, data?: unknown, config?: RequestOptions): Promise<T>;
    put<T = unknown>(url: string | URL, data?: unknown, config?: RequestOptions): Promise<T>;
    patch<T = unknown>(url: string | URL, data?: unknown, config?: RequestOptions): Promise<T>;
    extend(config: RequestOptions): PluginHttp;
}
