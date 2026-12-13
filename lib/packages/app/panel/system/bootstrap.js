import { panelSecret } from "./secret-field.js";
import { registeredThemes } from "../../../../src/core/config/plugin-themes.js";
import { cpus, freemem, totalmem } from 'node:os';
import { DEFAULTS } from "../../../../src/core/config/shape/defaults.js";
import { configRevision, publicConfig } from "../../../../src/core/config/index.js";
const STAGE = {
    online: 'connected',
    connecting: 'connecting',
    registered: 'connecting',
    offline: 'disconnected',
    error: 'disconnected',
};
export function connectionRows(enabled, rows) {
    return rows.map((row) => {
        const active = enabled && row.adapterEnabled !== false;
        return {
            ...(row.appId && { appId: row.appId }),
            ...(row.nickname && { nickname: row.nickname }),
            ...(row.avatar && { avatar: row.avatar }),
            nativeActions: row.nativeActions,
            protocol: row.protocol,
            platform: row.platform,
            instanceId: row.instance,
            ...(row.configured !== undefined && { configured: row.configured }),
            id: row.id,
            selfId: row.selfId,
            enabled: active,
            stage: active ? STAGE[row.status] || 'connecting' : 'disabled',
            status: row.status,
            reason: row.reason || '',
        };
    });
}
export function registerBootstrap({ getConfig, connections, mods, coreIsReady, http, bootId, VERSION, areModulesReady, adapterRegistry, }) {
    const { send, route, query } = http;
    const controlsView = () => ({
        enabled: Boolean(getConfig().enabled),
        debug: Boolean(getConfig().debug),
        safeMode: Boolean(getConfig().safeMode),
    });
    const connectionsView = () => connectionRows(Boolean(getConfig().enabled), connections());
    const navSummary = () => (mods ? mods.summarizeModules() : { navigationRevision: 0, modules: [] });
    const navRevision = () => (mods ? mods.navigationRevision() : 0);
    const bootstrapping = (res) => {
        if (coreIsReady())
            return false;
        send(res, 503, { ok: false, code: 'BOOTSTRAPPING', bootId });
        return true;
    };
    route('/panel/bootstrap', async (req, res) => {
        if (bootstrapping(res))
            return;
        const nav = navSummary();
        return {
            ok: true,
            bootId,
            configRevision: configRevision(),
            version: VERSION,
            controls: controlsView(),
            connections: connectionsView(),
            modulesReady: areModulesReady(),
            navigationRevision: nav.navigationRevision,
            modules: nav.modules,
            themes: registeredThemes(mods?.services),
            pages: mods ? mods.pages() : [],
        };
    });
    route('/panel/pulse', async (req, res) => {
        if (bootstrapping(res))
            return;
        return {
            ok: true,
            bootId,
            configRevision: configRevision(),
            navigationRevision: navRevision(),
            controls: controlsView(),
            connections: connectionsView(),
        };
    });
    let previous;
    route('/panel/machine', () => {
        const now = Date.now();
        if (!previous || now - previous.at >= 800) {
            const cores = cpus();
            const idle = cores.reduce((sum, core) => sum + core.times.idle, 0);
            const total = cores.reduce((sum, core) => sum + Object.values(core.times).reduce((a, b) => a + b, 0), 0);
            const cpu = previous && total > previous.total
                ? Math.round(100 * (1 - (idle - previous.idle) / (total - previous.total)))
                : null;
            previous = { at: now, total, idle, cpu };
        }
        const total = totalmem();
        return {
            ok: true,
            machine: { cpu: previous.cpu, memory: total - freemem(), total, uptime: process.uptime() },
        };
    });
    route('/panel/bots', async () => {
        return { ok: true, bots: adapterRegistry.list() };
    });
    route('/panel/browser', async (req) => {
        return {
            ok: true,
            ...(mods.use('browser')?.status(query(req).refresh === '1') ?? {
                found: false,
                candidates: [],
                message: '浏览器插件已停用',
            }),
        };
    });
    route('/panel/secret', async (req, res) => {
        if (req.method !== 'POST' || req.headers?.['x-aurabot-reveal'] !== '1') {
            return send(res, 403, { ok: false, message: '请从配置项查看密码' });
        }
        const ref = await http.readBody(req);
        return { ok: true, value: panelSecret(getConfig(), mods?.fields, ref) };
    });
    route('/panel/config', async (req, res) => {
        if (bootstrapping(res))
            return;
        return {
            ok: true,
            bootId,
            configRevision: configRevision(),
            defaults: DEFAULTS,
            config: publicConfig(getConfig(), mods?.fields),
        };
    });
}
