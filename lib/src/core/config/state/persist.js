import { ownerAuthorizationRevision, ownerScopeHash } from "../owner-authorization.js";
export { ownerAuthorizationRevision } from "../owner-authorization.js";
import { randomUUID } from 'node:crypto';
import { dataDir, readJson, writeJson } from "../../store/index.js";
import { normalize } from "./normalize.js";
import { organized } from "../../store/layout.js";
import { readSettings, writeSettings } from "./files.js";
const FILE = () => dataDir('config.json');
const snapshots = new WeakMap();
function fromFiles(raw) {
    const cfg = normalize(structuredClone(raw));
    snapshots.set(cfg, raw);
    return cfg;
}
export function loadConfig() {
    return organized() ? fromFiles(readSettings()) : normalize(readJson(FILE(), {}));
}
function withVectorMode(c) {
    const mode = c?.memory?.vector?.mode;
    if (!mode || c?.memory?.vector?.modeExplicit !== true)
        return c;
    return { ...c, memory: { ...c.memory, vector: { ...c.memory.vector, mode } } };
}
export function saveConfig(cfg, previous = loadConfig()) {
    const input = (() => {
        const hasMode = cfg?.memory?.vector && Object.hasOwn(cfg.memory.vector, 'mode');
        const prevMode = previous?.memory?.vector?.mode;
        if (hasMode || !prevMode || previous?.memory?.vector?.modeExplicit !== true)
            return cfg;
        return {
            ...(cfg || {}),
            memory: {
                ...(cfg?.memory || {}),
                vector: { ...(cfg?.memory?.vector || {}), mode: prevMode },
            },
        };
    })();
    const c = normalize(input);
    const scopeHash = ownerScopeHash(c);
    if (scopeHash) {
        const revision = previous?.ownerAuthorization?.scopeHash === scopeHash
            ? ownerAuthorizationRevision(previous)
            : '';
        c.ownerAuthorization = { scopeHash, revision: revision || randomUUID() };
    }
    else
        delete c.ownerAuthorization;
    if (organized())
        return fromFiles(writeSettings(withVectorMode(c), withVectorMode(previous), snapshots.get(previous)));
    writeJson(FILE(), withVectorMode(c));
    return c;
}
let configRevisionCounter = 0;
export function configRevision() {
    return configRevisionCounter;
}
export function commitConfig(cfg, previous = loadConfig()) {
    const c = saveConfig(cfg, previous);
    if (previous && JSON.stringify(withVectorMode(c)) === JSON.stringify(withVectorMode(previous))) {
        const saved = snapshots.get(c);
        if (saved)
            snapshots.set(previous, saved);
        return previous;
    }
    configRevisionCounter++;
    return c;
}
