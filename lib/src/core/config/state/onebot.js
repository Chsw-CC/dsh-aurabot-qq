import { isObj } from "./shared.js";
export const legacyOneBot = 'adapter-qq-onebot-v11';
export const oneBotModule = 'adapter-onebot';
export const notRainMeowOneBotModule = 'adapter-onebot-notrainmeow';
export function oneBotAccountId(instance, legacyInstances) {
    if (instance.split('@')[0] === oneBotModule && legacyInstances?.includes(instance))
        return legacyOneBot + instance.slice(oneBotModule.length);
    return instance;
}
function rewriteMovedBotScopes(config, moved) {
    if (!moved.size)
        return;
    const mapBotId = (value) => typeof value === 'string' && moved.has(value) ? moved.get(value) : value;
    if (Array.isArray(config.owners)) {
        for (const row of config.owners) {
            if (isObj(row) && typeof row.botId === 'string' && moved.has(row.botId)) {
                row.botId = moved.get(row.botId);
            }
        }
    }
    if (isObj(config.persona) && Array.isArray(config.persona.bindings)) {
        for (const row of config.persona.bindings) {
            if (isObj(row) && typeof row.botId === 'string' && moved.has(row.botId)) {
                row.botId = moved.get(row.botId);
            }
        }
    }
    if (isObj(config.chatModels)) {
        const pending = isObj(config.chatModels.pendingBots) ? config.chatModels.pendingBots : null;
        if (pending) {
            for (const [oldKey, newKey] of moved) {
                if (Object.hasOwn(pending, oldKey)) {
                    pending[newKey] ??= pending[oldKey];
                    delete pending[oldKey];
                }
            }
        }
        const bots = isObj(config.chatModels.bots) ? config.chatModels.bots : null;
        if (bots) {
            for (const key of Object.keys(bots)) {
                if (!key.startsWith('['))
                    continue;
                try {
                    const [platform, botId] = JSON.parse(key);
                    if (typeof botId === 'string' && moved.has(botId)) {
                        const nextKey = JSON.stringify([platform, moved.get(botId)]);
                        bots[nextKey] ??= bots[key];
                        delete bots[key];
                    }
                }
                catch { }
            }
        }
    }
    if (isObj(config.inboundAccess)) {
        for (const listKey of ['allBots', 'privateUsers', 'groups', 'blockedUsers', 'blockedGroups']) {
            const list = config.inboundAccess[listKey];
            if (!Array.isArray(list))
                continue;
            for (const row of list) {
                if (isObj(row) && typeof row.botId === 'string' && moved.has(row.botId)) {
                    row.botId = moved.get(row.botId);
                }
            }
        }
    }
    if (isObj(config.botOverrides)) {
        for (const pluginId of Object.keys(config.botOverrides)) {
            const table = config.botOverrides[pluginId];
            if (!isObj(table))
                continue;
            for (const entryKey of Object.keys(table)) {
                const entry = table[entryKey];
                if (!isObj(entry))
                    continue;
                if (typeof entry.adapterInstance === 'string' && moved.has(entry.adapterInstance)) {
                    entry.adapterInstance = moved.get(entry.adapterInstance);
                }
                if (typeof entry.botId === 'string' && moved.has(entry.botId)) {
                    entry.botId = moved.get(entry.botId);
                }
                const nextBotId = mapBotId(entry.botId);
                if (typeof entry.platform === 'string' && typeof nextBotId === 'string') {
                    const nextEntryKey = JSON.stringify([entry.platform, nextBotId]);
                    if (nextEntryKey !== entryKey) {
                        table[nextEntryKey] ??= entry;
                        delete table[entryKey];
                    }
                }
            }
        }
    }
}
const MANAGED_NOTRAINMEOW_STRIPPED_KEYS = [
    'wsUrl',
    'wsToken',
    'httpEnabled',
    'httpUrl',
    'httpToken',
    'connectionMode',
];
function stripManagedNotRainMeowFields(target) {
    if (!target || typeof target !== 'object')
        return false;
    let changed = false;
    for (const key of MANAGED_NOTRAINMEOW_STRIPPED_KEYS) {
        if (Object.hasOwn(target, key)) {
            delete target[key];
            changed = true;
        }
    }
    if (Array.isArray(target.instances)) {
        for (const item of target.instances) {
            if (!isObj(item) || !isObj(item.config))
                continue;
            for (const key of MANAGED_NOTRAINMEOW_STRIPPED_KEYS) {
                if (Object.hasOwn(item.config, key)) {
                    delete item.config[key];
                    changed = true;
                }
            }
        }
    }
    return changed;
}
export function migrateOneBotNotRainMeow(config) {
    const ext = isObj(config.ext) ? config.ext : null;
    if (!ext)
        return false;
    let strippedManaged = stripManagedNotRainMeowFields(isObj(ext[notRainMeowOneBotModule])
        ? ext[notRainMeowOneBotModule]
        : null);
    if (!isObj(ext[oneBotModule]))
        return strippedManaged;
    const srcExt = ext[oneBotModule];
    const modules = isObj(config.modules) ? config.modules : {};
    const srcMod = isObj(modules[oneBotModule]) ? modules[oneBotModule] : {};
    const srcInstances = Array.isArray(srcExt.instances) ? srcExt.instances : [];
    const baseIsNrm = !srcMod.baseDisabled && srcExt.connectionMode === 'notrainmeow';
    const movedInstances = [];
    const keptInstances = [];
    let strippedMode = Object.hasOwn(srcExt, 'connectionMode');
    for (const item of srcInstances) {
        if (!isObj(item))
            continue;
        const itemCfg = isObj(item.config) ? { ...item.config } : {};
        if (Object.hasOwn(itemCfg, 'connectionMode'))
            strippedMode = true;
        if (itemCfg.connectionMode === 'notrainmeow') {
            delete itemCfg.connectionMode;
            movedInstances.push({ ...item, config: itemCfg });
        }
        else {
            delete itemCfg.connectionMode;
            keptInstances.push({ ...item, config: itemCfg });
        }
    }
    if (!baseIsNrm && !movedInstances.length) {
        if (!strippedMode)
            return strippedManaged;
        delete srcExt.connectionMode;
        if (Array.isArray(srcExt.instances))
            srcExt.instances = keptInstances;
        return true;
    }
    const dstExt = isObj(ext[notRainMeowOneBotModule])
        ? { ...ext[notRainMeowOneBotModule] }
        : {};
    const dstMod = isObj(modules[notRainMeowOneBotModule])
        ? { ...modules[notRainMeowOneBotModule] }
        : {};
    const dstInstances = Array.isArray(dstExt.instances)
        ? [...dstExt.instances]
        : [];
    const dstBotIds = new Set(Array.isArray(dstMod.instanceBotIds)
        ? dstMod.instanceBotIds.filter((k) => typeof k === 'string')
        : []);
    const srcBotIds = new Set(Array.isArray(srcMod.instanceBotIds)
        ? srcMod.instanceBotIds.filter((k) => typeof k === 'string')
        : []);
    const movedKeys = new Map();
    if (baseIsNrm) {
        const { instances: _ignored, connectionMode: _mode, ...baseFields } = srcExt;
        const dstHasBase = !dstMod.baseDisabled &&
            Object.keys(dstExt).some((k) => k !== 'instances' && dstExt[k] !== undefined && dstExt[k] !== '');
        if (!dstHasBase) {
            Object.assign(dstExt, baseFields);
            dstMod.baseDisabled = false;
            if (srcMod.baseEnabled !== undefined)
                dstMod.baseEnabled = srcMod.baseEnabled;
            if (typeof srcMod.baseCreationId === 'string')
                dstMod.baseCreationId = srcMod.baseCreationId;
            movedKeys.set(oneBotModule, notRainMeowOneBotModule);
            dstBotIds.add(notRainMeowOneBotModule);
        }
        else {
            const fallbackId = 'migrated-' + (String(baseFields.selfId || '').trim() || 'base');
            if (!dstInstances.some((r) => String(r?.id ?? r?.name) === fallbackId)) {
                dstInstances.push({
                    id: fallbackId,
                    enabled: srcMod.enabled !== false && srcMod.baseEnabled !== false,
                    config: baseFields,
                });
            }
            const targetKey = notRainMeowOneBotModule + '@' + fallbackId;
            movedKeys.set(oneBotModule, targetKey);
            dstBotIds.add(targetKey);
        }
        srcBotIds.delete(oneBotModule);
        for (const key of Object.keys(srcExt)) {
            if (key !== 'instances')
                delete srcExt[key];
        }
        srcMod.baseDisabled = true;
        if (!keptInstances.length)
            srcMod.enabled = false;
    }
    else {
        delete srcExt.connectionMode;
    }
    for (const item of movedInstances) {
        const instId = String(item.id ?? item.name ?? '').trim();
        if (!instId)
            continue;
        if (!dstInstances.some((r) => String(r?.id ?? r?.name) === instId)) {
            dstInstances.push(item);
        }
        const oldKey = oneBotModule + '@' + instId;
        const newKey = notRainMeowOneBotModule + '@' + instId;
        movedKeys.set(oldKey, newKey);
        srcBotIds.delete(oldKey);
        dstBotIds.add(newKey);
    }
    const dstHasBaseNow = !dstMod.baseDisabled &&
        Object.keys(dstExt).some((k) => k !== 'instances' && dstExt[k] !== undefined && dstExt[k] !== '');
    if (!dstHasBaseNow && dstInstances.length) {
        dstMod.baseDisabled = true;
    }
    if (dstInstances.length)
        dstExt.instances = dstInstances;
    if (Array.isArray(srcExt.instances))
        srcExt.instances = keptInstances;
    const anyNrmEnabled = (baseIsNrm && srcMod.enabled !== false && srcMod.baseEnabled !== false) ||
        movedInstances.some((item) => item.enabled !== false && srcMod.enabled !== false);
    dstMod.enabled = Boolean(dstMod.enabled || anyNrmEnabled);
    dstMod.instanceBotIds = [...dstBotIds];
    srcMod.instanceBotIds = [...srcBotIds];
    if (srcMod.baseDisabled && !keptInstances.length)
        srcMod.enabled = false;
    ext[oneBotModule] = srcExt;
    stripManagedNotRainMeowFields(dstExt);
    ext[notRainMeowOneBotModule] = dstExt;
    modules[oneBotModule] = srcMod;
    modules[notRainMeowOneBotModule] = dstMod;
    config.modules = modules;
    config.ext = ext;
    rewriteMovedBotScopes(config, movedKeys);
    return true;
}
export function migrateOneBot(config) {
    const modules = isObj(config.modules) ? config.modules : {};
    const ext = isObj(config.ext) ? config.ext : {};
    if (!Object.hasOwn(modules, legacyOneBot) && !Object.hasOwn(ext, legacyOneBot))
        return false;
    if (Object.hasOwn(modules, oneBotModule) || Object.hasOwn(ext, oneBotModule))
        throw Error('新旧 OneBot 配置同时存在，请核对后再迁移');
    const state = isObj(modules[legacyOneBot]) ? modules[legacyOneBot] : {};
    const settings = ext[legacyOneBot];
    const instances = new Set();
    if (!state.baseDisabled)
        instances.add(oneBotModule);
    if (isObj(settings) && Array.isArray(settings.instances)) {
        for (const item of settings.instances) {
            const id = item?.id ?? item?.name;
            if (typeof id === 'string' && id)
                instances.add(oneBotModule + '@' + id);
        }
    }
    const rename = (key) => key.split('@')[0] === legacyOneBot ? oneBotModule + key.slice(legacyOneBot.length) : key;
    if (Array.isArray(state.instanceBotIds))
        state.instanceBotIds = state.instanceBotIds
            .filter((key) => typeof key === 'string')
            .map(rename);
    state.legacyOneBotInstances = [...instances];
    modules[oneBotModule] = state;
    if (settings !== undefined)
        ext[oneBotModule] = settings;
    delete modules[legacyOneBot];
    delete ext[legacyOneBot];
    config.modules = modules;
    config.ext = ext;
    const pending = isObj(config.chatModels) ? config.chatModels.pendingBots : undefined;
    if (isObj(pending))
        for (const key of Object.keys(pending)) {
            if (rename(key) === key)
                continue;
            pending[rename(key)] ??= pending[key];
            delete pending[key];
        }
    return true;
}
