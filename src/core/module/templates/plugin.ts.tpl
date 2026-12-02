import { Schema, type Ctx } from '@aurabot/plugin-api'

export const name = {{DISPLAY_NAME}}
export const usage = '设置问候语并保存，发送问候指令即可查看回复。'
export const config = Schema.object({ greeting: Schema.string().default('你好').description('问候语') })

export function apply(ctx: Ctx, config: { greeting: string }) {
  ctx.command({{COMMAND}}).action(async ({ session }) => {
    await session.send(config.greeting)
  })
}
