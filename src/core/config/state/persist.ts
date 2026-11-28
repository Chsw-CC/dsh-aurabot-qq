import { createHash, randomUUID } from 'node:crypto'
import { dataDir, readJson, writeJson } from '../../store/index.ts'
import { normalize } from './normalize.ts'
import type { AurabotConfig } from '../shape/defaults.ts'

const FILE = () => dataDir('config.json')

export function loadConfig() {
  return normalize(readJson(FILE(), {}))
}

type OwnerConfig = Partial<Pick<AurabotConfig, 'owners' | 'ownerAuthorization'>>

function ownerScopeHash(cfg: OwnerConfig): string {
  if (!cfg.owners?.length) return ''
  const scopes = cfg.owners.map(({ platform, botId, userId }) => JSON.stringify([platform, botId ?? null, userId])).sort()
  return createHash('sha256').update(JSON.stringify(scopes)).digest('hex')
}

export function ownerAuthorizationRevision(cfg: OwnerConfig): string {
  const binding = cfg.ownerAuthorization
  return binding?.scopeHash && binding.scopeHash === ownerScopeHash(cfg) && typeof binding.revision === 'string'
    && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(binding.revision) ? binding.revision : ''
}

// vector.mode 是 normalize 里的不可枚举派生值；JSON.stringify 会丢掉它，
// 面板切「本地/在线」就永远写不进 config.json。落盘前复制一份并把它变成可枚举字段。
function withVectorMode(c) {
  const mode = c?.memory?.vector?.mode
  // 只持久化用户显式选择过的 mode；默认 local 是从空 baseUrl 推出来的派生值，写盘后会
  // 在下次 load 被误当成 modeExplicit=true，导致旧客户端只传 baseUrl 永远切不到在线。
  if (!mode || c?.memory?.vector?.modeExplicit !== true) return c
  return { ...c, memory: { ...c.memory, vector: { ...c.memory.vector, mode } } }
}

export function saveConfig(cfg, previous = loadConfig()) {
  // 非枚举的 vector.mode 经 spread/structuredClone 会丢；调用方没显式带 mode 时，
  // 沿用上一份权威配置的 mode，避免一次无关保存把「本地」又推回 baseUrl 推断的 remote。
  const input = (() => {
    const hasMode = cfg?.memory?.vector && Object.hasOwn(cfg.memory.vector, 'mode')
    const prevMode = previous?.memory?.vector?.mode
    if (hasMode || !prevMode || previous?.memory?.vector?.modeExplicit !== true) return cfg
    return { ...(cfg || {}), memory: { ...(cfg?.memory || {}), vector: { ...(cfg?.memory?.vector || {}), mode: prevMode } } }
  })()
  const c = normalize(input)
  // Only the previous authoritative configuration can carry an authorization forward.
  const scopeHash = ownerScopeHash(c)
  if (scopeHash) {
    const revision = previous?.ownerAuthorization?.scopeHash === scopeHash ? ownerAuthorizationRevision(previous) : ''
    c.ownerAuthorization = { scopeHash, revision: revision || randomUUID() }
  } else delete c.ownerAuthorization
  writeJson(FILE(), withVectorMode(c))
  return c
}

// ---------- 面板首屏提速：配置提交版本（方案 §2.2） ----------
// 「持久化落盘 + 发布新内存配置 + configRevision 递增」收敛为一个同步提交函数 commitConfig：
// 启动初始化、面板 /save、运行期模块/命令/面板写入等各路径统一走它，保证版本号在实例内单调递增。
let configRevisionCounter = 0
/** 当前已发布配置的版本号（本次宿主实例内单调递增；重启后随新 bootId 从头计）。 */
export function configRevision() { return configRevisionCounter }
/**
 * 同步提交一份配置：落盘 + 递增版本。归一化结果与已发布配置完全一致时，不重复落盘、不递增——
 * 「只提交了没变化的字段」的面板保存回执返回接纳时的版本。返回值语义与 saveConfig 一致
 * （归一化后的配置），既有调用方（含模块 API setConfig）不受影响。
 */
export function commitConfig(cfg, previous = loadConfig()) {
  const c = saveConfig(cfg, previous)
  // JSON.stringify 看不到不可枚举的 vector.mode；比较时要把它带上，否则只切本地/在线会被当成没变化。
  if (previous && JSON.stringify(withVectorMode(c)) === JSON.stringify(withVectorMode(previous))) return previous
  configRevisionCounter++
  return c
}
