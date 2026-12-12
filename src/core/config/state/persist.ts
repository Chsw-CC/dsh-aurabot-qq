import { ownerAuthorizationRevision, ownerScopeHash } from '../owner-authorization.ts'
export { ownerAuthorizationRevision } from '../owner-authorization.ts'
import { randomUUID } from 'node:crypto'
import { dataDir, readJson, writeJson } from '../../store/index.ts'
import { normalize } from './normalize.ts'
import type { AurabotConfig } from '../shape/defaults.ts'

import { organized } from '../../store/layout.ts'
import { readSettings, writeSettings } from './files.ts'

const FILE = () => dataDir('config.json')

const snapshots = new WeakMap<object, Record<string, any>>()
function fromFiles(raw: Record<string, any>) {
  const cfg = normalize(structuredClone(raw))
  snapshots.set(cfg, raw)
  return cfg
}

export function loadConfig() {
  return organized() ? fromFiles(readSettings()) : normalize(readJson(FILE(), {}))
}

function withVectorMode(c) {
  const mode = c?.memory?.vector?.mode

  if (!mode || c?.memory?.vector?.modeExplicit !== true) return c
  return { ...c, memory: { ...c.memory, vector: { ...c.memory.vector, mode } } }
}

export function saveConfig(cfg, previous = loadConfig()) {
  const input = (() => {
    const hasMode = cfg?.memory?.vector && Object.hasOwn(cfg.memory.vector, 'mode')
    const prevMode = previous?.memory?.vector?.mode
    if (hasMode || !prevMode || previous?.memory?.vector?.modeExplicit !== true) return cfg
    return {
      ...(cfg || {}),
      memory: {
        ...(cfg?.memory || {}),
        vector: { ...(cfg?.memory?.vector || {}), mode: prevMode },
      },
    }
  })()
  const c = normalize(input)

  const scopeHash = ownerScopeHash(c)
  if (scopeHash) {
    const revision =
      previous?.ownerAuthorization?.scopeHash === scopeHash
        ? ownerAuthorizationRevision(previous)
        : ''
    c.ownerAuthorization = { scopeHash, revision: revision || randomUUID() }
  } else delete c.ownerAuthorization
  if (organized())
    return fromFiles(
      writeSettings(withVectorMode(c), withVectorMode(previous), snapshots.get(previous)),
    )
  writeJson(FILE(), withVectorMode(c))
  return c
}

let configRevisionCounter = 0

export function configRevision() {
  return configRevisionCounter
}

export function commitConfig(cfg, previous = loadConfig()) {
  const c = saveConfig(cfg, previous)

  if (previous && JSON.stringify(withVectorMode(c)) === JSON.stringify(withVectorMode(previous))) {
    // 首次落盘可能补齐默认值。复用配置对象时也要保留本次写入后的原始快照。
    const saved = snapshots.get(c)
    if (saved) snapshots.set(previous, saved)
    return previous
  }
  configRevisionCounter++
  return c
}
