import findChrome from 'puppeteer-finder';
import { isAbsolute } from 'node:path';
import { executable } from "./executable.js";
const overrides = ['AURABOT_BROWSER', 'PUPPETEER_EXECUTABLE_PATH', 'CHROME_PATH'];
let cache;
export function findBrowsers(refresh = false) {
    if (cache && !refresh)
        return cache.slice();
    const found = new Map();
    const add = (path, source) => {
        const key = process.platform === 'win32' ? path.toLowerCase() : path;
        if (path && !found.has(key) && executable(path))
            found.set(key, { path, source });
    };
    for (const env of overrides)
        add(process.env[env]?.trim() || '', 'env:' + env);
    try {
        add(findChrome(), 'puppeteer-finder');
    }
    catch { }
    cache = [...found.values()];
    return cache.slice();
}
export function findBrowser(refresh = false) {
    return findBrowsers(refresh)[0]?.path ?? null;
}
export function browserStatus(refresh = false, configured = '') {
    const selected = configured.trim();
    const detected = findBrowsers(refresh);
    if (selected && (!isAbsolute(selected) || !executable(selected))) {
        return {
            found: false,
            path: '',
            candidates: detected,
            message: '自定义路径没有可执行的浏览器，请检查路径或留空自动检测。',
        };
    }
    const candidates = selected
        ? [
            { path: selected, source: 'config' },
            ...detected.filter((candidate) => candidate.path !== selected),
        ]
        : detected;
    return {
        found: Boolean(candidates.length),
        path: candidates[0]?.path || '',
        candidates,
        message: candidates.length
            ? ''
            : '请在本机安装 Chrome 或 Edge，也可用 AURABOT_BROWSER 指定可执行文件。',
    };
}
