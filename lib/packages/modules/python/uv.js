import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { readZip } from "../../../src/core/module/market/zip.js";
import { UV_SOURCES } from "../../../src/core/support/util/uv-sources.js";
const WHEELS = {
    x64: {
        path: 'packages/3a/ad/3c2a81d66d1839063662e5b6c0002ec31f8ee987dbc5295747627ca6160a/uv-0.13.5-py3-none-manylinux_2_17_x86_64.manylinux2014_x86_64.whl',
        sha256: 'fa8d26e08e34c29c0c4e820cf3181757086d547240b4f4d31ff1d8bd810ca946',
    },
    arm64: {
        path: 'packages/e8/2e/5bf9acf9d11fb790420e258a875e13bba36bc890858350642aca185efe0e/uv-0.13.5-py3-none-manylinux_2_17_aarch64.manylinux2014_aarch64.musllinux_1_1_aarch64.whl',
        sha256: '2386c2dc9b59fc1d39b1c500e4319d71d3268232eb3b38e29cd6775d6269e8d4',
    },
};
export async function installUv(dest, signal) {
    const linuxWheel = process.platform === 'linux' && WHEELS[process.arch];
    const sources = linuxWheel
        ? ['https://mirrors.aliyun.com/pypi/', 'https://files.pythonhosted.org/'].map((base) => ({
            url: base + linuxWheel.path,
            sha256: linuxWheel.sha256,
        }))
        : process.platform === 'win32' && process.arch === 'x64'
            ? UV_SOURCES.filter((source) => source.sha256)
            : [];
    if (!sources.length)
        throw Error('此平台请先安装 uv 或指定 AURABOT_UV');
    const stage = dest + '.' + randomUUID() + '.download';
    const entry = 'uv-0.13.5.data/scripts/' + (process.platform === 'win32' ? 'uv.exe' : 'uv');
    let lastError;
    for (const source of sources) {
        try {
            const timeout = AbortSignal.timeout(120_000);
            const response = await fetch(source.url, { signal: AbortSignal.any([signal, timeout]) });
            if (!response.ok)
                throw new Error('HTTP ' + response.status);
            const bytes = Buffer.from(await response.arrayBuffer());
            if (createHash('sha256').update(bytes).digest('hex') !== source.sha256)
                throw new Error('下载的 uv 校验不通过');
            const uv = readZip(bytes, 256 * 1024 * 1024).get(entry);
            if (!uv)
                throw new Error('安装包里找不到 uv');
            mkdirSync(dirname(dest), { recursive: true });
            try {
                signal.throwIfAborted();
                writeFileSync(stage, uv, { mode: 0o755, flag: 'wx' });
                renameSync(stage, dest);
            }
            finally {
                rmSync(stage, { force: true });
            }
            return dest;
        }
        catch (error) {
            signal?.throwIfAborted();
            lastError = error;
        }
    }
    throw new Error('uv 下载失败：' + lastError?.message);
}
