import { INSTANCE_RE } from "../../../../src/core/module/loader.js";
import { pluginDataDir } from "../../../../src/core/store/index.js";
import { existsSync, rmSync } from 'node:fs';
import { accountFile, sessionFile, readSession, writeSession, } from "../../../modules/bilibili/session.js";
const adapterId = 'adapter-bilibili';
export function accountSessionFile(instance, uid) {
    if (instance && !INSTANCE_RE.test(instance))
        throw Error('无效的哔哩哔哩实例名');
    return sessionFile(pluginDataDir(adapterId, instance), uid);
}
export function migrateBilibiliSessions(cfg) {
    const old = cfg.ext?.[adapterId];
    if (!old)
        return cfg;
    const migrate = (settings, instance) => {
        if (!settings)
            return settings;
        const uid = String(settings.selfId ?? old.selfId ?? '');
        if (!/^\d{1,32}$/.test(uid)) {
            if (settings.cookie)
                throw Error('无法迁移缺少 UID 的哔哩哔哩账号');
            if (!Object.hasOwn(settings, 'cookie'))
                return settings;
            const { cookie, ...rest } = settings;
            return rest;
        }
        const legacy = accountSessionFile(instance, uid);
        const file = accountFile(uid);
        if (settings.cookie)
            writeSession(file, settings.cookie);
        else if (!existsSync(file)) {
            const cookie = readSession(legacy);
            if (cookie)
                writeSession(file, cookie);
        }
        if (existsSync(legacy) && existsSync(file))
            rmSync(legacy);
        if (!Object.hasOwn(settings, 'cookie'))
            return settings;
        const { cookie, ...rest } = settings;
        return rest;
    };
    let base = migrate(old, '');
    if (Array.isArray(old.instances)) {
        const rows = old.instances.map((row) => {
            if (!row?.config)
                return row;
            const instance = row.id ?? row.name;
            if (!instance && row.config.cookie)
                throw Error('无法迁移缺少实例名的哔哩哔哩账号');
            if (!instance)
                return row;
            const config = migrate(row.config, instance);
            return config === row.config ? row : { ...row, config };
        });
        if (rows.some((row, i) => row !== old.instances[i]))
            base = { ...base, instances: rows };
    }
    return base === old ? cfg : { ...cfg, ext: { ...cfg.ext, [adapterId]: base } };
}
