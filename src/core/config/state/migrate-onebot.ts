import { legacyOneBot, oneBotModule } from './onebot.ts'
import { isDeepStrictEqual } from 'node:util'
import { isObj, type RawConfig } from './shared.ts'

export function migrateOneBot(config: RawConfig) {
  const modules = isObj(config.modules) ? config.modules : {}
  const ext = isObj(config.ext) ? config.ext : {}
  if (!Object.hasOwn(modules, legacyOneBot) && !Object.hasOwn(ext, legacyOneBot)) return false
  // 升级中断时可能同时留下空壳或完全相同的两份配置。不能跨网关拼接地址和令牌。
  const nonempty = (value: unknown) => isObj(value) && Object.keys(value).length > 0
  const oldSettings = ext[legacyOneBot]
  const current = ext[oneBotModule]
  const oldState = isObj(modules[legacyOneBot]) ? modules[legacyOneBot] : {}
  const newState = isObj(modules[oneBotModule]) ? modules[oneBotModule] : {}
  if ((nonempty(oldSettings) && nonempty(current) && !isDeepStrictEqual(oldSettings, current)) ||
      Object.keys(oldState).some((k) => Object.hasOwn(newState, k) && !isDeepStrictEqual(oldState[k], newState[k])))
    throw Error('新旧 OneBot 配置冲突，已保留两份原配置。请核对 adapter-qq-onebot-v11 和 adapter-onebot 的账号、地址与实例设置。')
  const useLegacyIdentity = nonempty(oldSettings) || !nonempty(current)
  const state = useLegacyIdentity ? { ...newState, ...oldState } : { ...newState }
  const settings = nonempty(oldSettings) ? oldSettings : (current ?? oldSettings)
  const instances = new Set<string>()
  if (!state.baseDisabled) instances.add(oneBotModule)
  if (isObj(settings) && Array.isArray(settings.instances)) {
    for (const item of settings.instances) {
      const id = item?.id ?? item?.name
      if (typeof id === 'string' && id) instances.add(oneBotModule + '@' + id)
    }
  }
  const rename = (key: string) =>
    key.split('@')[0] === legacyOneBot ? oneBotModule + key.slice(legacyOneBot.length) : key
  // 连接范围跟随实例名，主人、白名单与会话继续使用原账号 ID。
  const ranges = isObj(config.adapterRanges) ? config.adapterRanges : undefined
  if (ranges) {
    const moved = { ...ranges }
    for (const key of Object.keys(ranges)) {
      const target = rename(key)
      if (target === key) continue
      if (Object.hasOwn(ranges, target) && !isDeepStrictEqual(ranges[target], ranges[key]))
        throw Error(`新旧 OneBot 实例 ${target} 的收信范围冲突，请核对私聊和频道设置`)
      moved[target] = ranges[key]
      delete moved[key]
    }
    config.adapterRanges = moved
  }
  if (Array.isArray(state.instanceBotIds))
    state.instanceBotIds = state.instanceBotIds
      .filter((key): key is string => typeof key === 'string')
      .map(rename)
  if (useLegacyIdentity)
    state.legacyOneBotInstances = [...instances]
  modules[oneBotModule] = state
  if (settings !== undefined) ext[oneBotModule] = settings
  delete modules[legacyOneBot]
  delete ext[legacyOneBot]
  config.modules = modules
  config.ext = ext
  const pending = isObj(config.chatModels) ? config.chatModels.pendingBots : undefined
  if (isObj(pending))
    for (const key of Object.keys(pending)) {
      if (rename(key) === key) continue
      pending[rename(key)] ??= pending[key]
      delete pending[key]
    }
  return true
}
