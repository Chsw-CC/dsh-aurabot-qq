import type { PluginContext } from '../../../../../src/types/plugin/ctx.ts'
import { qqVoiceData } from '../../voice.ts'
import { createQQOfficialBotSpec, type QQOfficialBotSpecOptions } from './index.ts'

import { Schema } from '../../../../../src/core/config/shape/schema.ts'

export const name = 'adapter-qq-official'
export const usage =
  '添加机器人时，可以用手机 QQ 扫码授权，也可以手动填写 QQ 开放平台的 `AppID` 和 `AppSecret`。'
export const kind = 'adapter'
export const reusable = true
export const reloadOnConfig = true
export const config = Schema.object({
  appId: Schema.string().required().description('机器人 AppID'),
  clientSecret: Schema.string().required().role('secret').description('机器人 AppSecret'),
  markdownEnabled: Schema.boolean()
    .default(false)
    .title('原生 Markdown 消息')
    .description('QQ 开放平台已为此机器人开通原生 Markdown 权限时启用。'),
})

export async function apply(ctx: PluginContext, config: QQOfficialBotSpecOptions) {
  if (config.appId && config.clientSecret)
    await ctx.adapter(
      createQQOfficialBotSpec({
        voiceData: (source) => qqVoiceData(ctx, source),
        voiceAvailable: () => Boolean(ctx.silk),
      }),
      config,
    )
}
