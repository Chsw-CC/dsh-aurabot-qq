import type { PluginContext } from '../../../../../src/types/plugin/ctx.ts'
import { applyOneBotAdapter, createOneBotSchema, type OneBotRuntimeConfig } from './runtime.ts'

export type Config = OneBotRuntimeConfig

export const kind = 'adapter'
export const reusable = true
export const reloadOnConfig = true
export const name = 'adapter-onebot'
export const usage =
  '手动连接已有 OneBot V11 网关（NapCat / LLOneBot / Lagrange 等）时，填写机器人的 QQ 号和网关的**正向 WebSocket 地址**。网关设置了访问令牌时，请填写相同的令牌。支持右键复制配置以同时接入多个 QQ 号。'
export const config = createOneBotSchema()

export function apply(ctx: PluginContext, config: Config) {
  return applyOneBotAdapter(ctx, config, {
    adapterName: name,
    mode: 'external',
  })
}
