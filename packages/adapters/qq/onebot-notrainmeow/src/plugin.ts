import type { PluginContext } from '../../../../../src/types/plugin/ctx.ts'
import {
  ensureNotRainMeowAccountReady,
  releaseNotRainMeowRuntime,
  retainNotRainMeowRuntime,
} from '../../onebot-v11/src/notrainmeow.ts'
import {
  applyOneBotAdapter,
  createNotRainMeowOneBotSchema,
  type OneBotManagedRuntimeConfig,
} from '../../onebot-v11/src/runtime.ts'

export type Config = OneBotManagedRuntimeConfig

export const kind = 'adapter'
export const reusable = true
export const reloadOnConfig = true
export const name = 'adapter-onebot-notrainmeow'
export const usage =
  '内置托管 NotRainMeow 注入本机 QQ 客户端并随适配器自动启停，内部自动维护 OneBot 连接与端口恢复，与手动 OneBot 适配器互相独立。支持右键复制配置接入多个本机 QQ 号。'
export const config = createNotRainMeowOneBotSchema()

export function apply(ctx: PluginContext, config: Config) {
  return applyOneBotAdapter(ctx, config, {
    adapterName: name,
    mode: 'notrainmeow',
    onAcquire: (pluginCtx) => retainNotRainMeowRuntime(pluginCtx.instanceId),
    onRelease: (pluginCtx) => releaseNotRainMeowRuntime(pluginCtx.instanceId),
    prepare: (pluginCtx, activeConfig, signal) =>
      ensureNotRainMeowAccountReady({
        selfId: activeConfig.selfId,
        signal,
        log: pluginCtx.logger,
        getGithubOptions: () => pluginCtx.root.config.github,
      }),
  })
}
