// 适配器插件化：一个适配器就是「注册 bot → 连接 → 上线 → 可用 → 断开 → 下线」。
//
// 适配器不是宿主的内置特例，而是普通插件里调 ctx.adapter(spec, config)：
// 宿主负责把它挂进 bots、发上线/下线事件、模块卸载时断开。

import type { AdapterHandle, AdapterRuntime, AdapterSpec } from '../../../types/adapter/adapter.ts'
import type { ConnectedBot as BotLike } from '../../../types/adapter/protocol.ts'
import type { AdapterBot } from '../../../types/adapter/protocol.ts'
import { wrapAdapterBot } from '../instance/bot.ts'
import type { BotRegistry } from '../instance/registry.ts'

export type { AdapterHandle, AdapterInfo, AdapterRuntime, AdapterSpec } from '../../../types/adapter/adapter.ts'

export interface StartAdapterOptions {
  active?: () => boolean
  statusChanged?: (reason?: string) => void
  /**
   * 已经解析好的平台名。
   *
   * 适配器注册表会先跑一遍 `resolvePlatform(config)`（Satori 的真实平台写在配置里），
   * 这里必须接住那个结果，否则再按 `spec.platform` 算一次就会和 `runtime.platform` 对不上。
   */
  platform?: string
  /**
   * 宿主统一包装 bot 的发送方法。
   *
   * 调试模式闸门、`<voice>` 合成这些是**所有**平台都要的，
   * 不能让每个适配器各写一遍（写漏一个就等于那个平台能绕过调试模式真发消息）。
   */
  wrapBot?: (bot: AdapterBot, spec: AdapterSpec) => BotLike
}

/**
 * 启动一个适配器实例。
 * 顺序固定：连接成功 → 进注册表 → 发 online。连接失败什么都不留下。
 */
export async function startAdapter(
  registry: BotRegistry,
  spec: AdapterSpec,
  config: unknown,
  runtime: AdapterRuntime,
  options: StartAdapterOptions = {},
): Promise<AdapterHandle> {
  if (!spec || typeof spec.connect !== 'function') throw new Error('适配器要有 connect(config, runtime)')
  const platform = String(
    options.platform || spec.resolvePlatform?.(config) || spec.platform || runtime.platform || '',
  ).trim()
  if (!platform) throw new Error('适配器要声明 platform')

  let bot: BotLike | undefined
  let online = false
  let closed = false
  const statusChanged = (reason?: string) => {
    if (closed || !bot || runtime.signal?.aborted || registry.get(bot.id, platform) !== bot) return
    const next = bot.status === 'online'
    if (online !== next) {
      online = next
      if (online) registry.emit('online', bot)
      else registry.emit('offline', bot, reason || 'disconnected')
    }
    options.statusChanged?.(next ? undefined : reason)
  }
  const connected = await spec.connect(config, { ...runtime, platform, statusChanged })
  try {
    if (options.active && !options.active()) throw new Error(`适配器 ${platform} 已停止`)
    if (!connected || typeof connected.id !== 'string' || !connected.id) {
      throw new Error(`适配器 ${platform} 的 connect 要返回带 id 的 bot 实例`)
    }
    if (connected.platform !== platform) throw new Error(`适配器 ${platform} 返回的 bot.platform 是「${connected.platform}」，两边要一致`)
    bot = options.wrapBot ? options.wrapBot(connected, { ...spec, platform }) : wrapAdapterBot(connected, {allowed:()=>!closed && !runtime.signal?.aborted, log:runtime.log, speak:runtime.speak, inboundEvents:spec.events})
  } catch (error) {
    if (connected) await spec.disconnect?.(connected, config)
    throw error
  }

  registry.add(bot)
  statusChanged()
  const registered = bot
  return {
    bot,
    async dispose() {
      if (closed) return
      closed = true
      if (registry.remove(registered) && online) registry.emit('offline', registered, 'disconnected')
      try {
        // 用适配器自己的实例断开：包装层只是发送闸门，不是它认识的 bot
        await spec.disconnect?.(connected, config)
      } catch (error) {
        runtime.log(`适配器 ${platform} 断开时出错：${String((error as Error)?.message ?? error)}`)
      }
    },
  }
}
