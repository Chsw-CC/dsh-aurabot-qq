import { existsSync, readFileSync, watch } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reloadLine } from "../../src/core/support/log/dev-reload.js";
import { spawn } from 'node:child_process';
import net from 'node:net';
import { ROOT } from "../../src/core/support/util/root.js";
import { dataDir, ensureDir } from "../../src/core/store/index.js";
export function underTest() {
    if (process.env.NODE_TEST_CONTEXT)
        return true;
    return process.argv.some((arg) => arg === '--test');
}
export function ensureDevBuild(log, ctx) {
    if (process.env.AURABOT_DEV !== '1' || process.env.AURABOT_DEV_WATCH === '0')
        return;
    if (underTest())
        return;
    ctx.on('hmr/reload', (reloads) => {
        for (const { filename } of reloads.values()) {
            if (!filename?.startsWith('file:'))
                continue;
            const path = relative(ROOT, fileURLToPath(filename));
            if (path === 'dev.mjs' || /^packages[\\/]app[\\/]index\.ts$/.test(path))
                console.log(reloadLine('后端热重载完成', path));
        }
    });
    const clients = ctx.get?.('clientModules', false);
    if (clients?.onRebuilt) {
        const { name } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
        if (typeof clients.rebuilt === 'function')
            ctx.effect(() => {
                const dist = join(ROOT, 'dist');
                ensureDir(dist);
                try {
                    const watcher = watch(dist, { persistent: false }, (_, file) => {
                        if (file && file !== 'client.js')
                            return;
                        try {
                            clients.rebuilt(name);
                        }
                        catch (error) {
                            log.warn('前端通知失败，交由宿主检测', error.message);
                        }
                    });
                    watcher.on('error', (error) => log.warn('前端监听失败，交由宿主检测', error.message));
                    return () => watcher.close();
                }
                catch (error) {
                    log.warn('前端监听不可用，交由宿主检测', error.message);
                }
            }, 'aurabot: 前端构建通知');
        ctx.effect(() => clients.onRebuilt((id) => {
            if (id === name)
                console.log(reloadLine('前端已通知更新', 'dist/client.js'));
        }), 'aurabot: 前端热更新日志');
    }
    try {
        const devScript = join(ROOT, 'scripts', 'dev.mjs');
        const esbuildPkg = join(ROOT, 'node_modules', 'esbuild', 'package.json');
        if (!existsSync(devScript) || !existsSync(esbuildPkg))
            return;
        ensureDir(dataDir());
        const pidFile = dataDir('dev-build.pid');
        const compilerAlive = () => {
            try {
                const pids = readFileSync(pidFile, 'utf8').trim().split(/\s+/).filter(Boolean);
                if (!pids.length)
                    return false;
                return pids.every((pid) => {
                    try {
                        process.kill(Number(pid), 0);
                        return true;
                    }
                    catch {
                        return false;
                    }
                });
            }
            catch {
                return false;
            }
        };
        const startCompiler = () => {
            if (compilerAlive())
                return;
            try {
                const child = spawn(process.execPath, [devScript], {
                    cwd: ROOT,
                    stdio: 'ignore',
                    detached: true,
                    windowsHide: true,
                });
                child.on('error', (error) => log.warn('后台编译没起来：', error.message));
                child.unref();
            }
            catch (error) {
                log.warn('后台编译没起来：', error.message);
            }
        };
        startCompiler();
        if (!globalThis.__aurabotDevWatch) {
            try {
                globalThis.__aurabotDevWatch = watch(join(ROOT, 'client'), { recursive: true, persistent: false }, () => startCompiler());
                globalThis.__aurabotDevWatch.on?.('error', () => {
                    globalThis.__aurabotDevWatch = null;
                });
            }
            catch (error) {
                log.warn('前端目录监听没起来：', error.message);
            }
        }
    }
    catch (error) {
        log.warn('后台编译没起来：', error.message);
    }
}
export function tcpOpen(port, host = '127.0.0.1', timeoutMs = 800) {
    return new Promise((resolve) => {
        const socket = new net.Socket();
        let done = false;
        const finish = (value) => {
            if (done)
                return;
            done = true;
            try {
                socket.destroy();
            }
            catch (error) { }
            resolve(value);
        };
        socket.setTimeout(timeoutMs);
        socket.once('connect', () => finish(true));
        socket.once('timeout', () => finish(false));
        socket.once('error', () => finish(false));
        socket.connect(port, host);
    });
}
