const operations = {
    generateImage: ['generate'],
    generateVideo: ['generate'],
    tts: ['speak'],
    voice: ['speak'],
    asr: ['recognize', 'cloud'],
    sing: ['convertSpeech'],
    convertSpeech: ['convertSpeech'],
    transcribe: ['transcribe'],
    silk: ['encode', 'decode', 'transfer'],
    http: ['fetch'],
    ffmpeg: ['run'],
    puppeteer: ['render', 'launch', 'page'],
    browser: [],
    bilibili: [],
    paintings: [],
    database: ['get', 'set', 'create', 'remove', 'upsert', 'eval', 'getStats'],
    'database-backend': [],
};
const metadata = new Set([
    'status',
    'ready',
    'configured',
    'active',
    'enabled',
    'serviceReady',
    'checkService',
    'testService',
    'dispose',
]);
export function observeService(target, name, begin) {
    const methods = new Map();
    function invoke(fn, receiver, args, method) {
        const finish = begin();
        if (!finish)
            return Reflect.apply(fn, receiver, args);
        const reject = (error) => {
            finish('failed', error instanceof Error ? error.message : String(error));
            throw error;
        };
        const settle = (value) => {
            if (value?.ok === false)
                finish('failed', value.message ||
                    (value.status ? 'HTTP ' + value.status + ' ' + (value.statusText || '') : '请求失败'));
            else if (name === 'asr' && method === 'recognize' && !value?.text)
                finish('failed', '未取得识别结果');
            else
                finish('ready');
            return value;
        };
        try {
            const result = Reflect.apply(fn, receiver, args);
            if (result instanceof Promise)
                return result.then(settle, reject);
            if (!method || operations[name]?.includes(method) || result?.ok !== undefined)
                settle(result);
            return result;
        }
        catch (error) {
            return reject(error);
        }
    }
    return new Proxy(target, {
        apply: (fn, self, args) => invoke(fn, self, args),
        get(obj, key) {
            const value = Reflect.get(obj, key, obj);
            if (typeof value !== 'function' || typeof key !== 'string')
                return value;
            const fixed = Reflect.getOwnPropertyDescriptor(obj, key);
            if (fixed && !fixed.configurable && fixed.writable === false)
                return value;
            const cached = methods.get(key);
            if (cached?.original === value)
                return cached.call;
            const track = operations[name] ? operations[name].includes(key) : !metadata.has(key);
            const call = track ? (...args) => invoke(value, obj, args, key) : value.bind(obj);
            methods.set(key, { original: value, call });
            return call;
        },
    });
}
