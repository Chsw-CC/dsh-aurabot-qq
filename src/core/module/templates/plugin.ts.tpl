import { Schema, type Ctx } from '@aurabot/plugin-api'

export const name = {{DISPLAY_NAME}}
export const config = Schema.object({ greeting: Schema.string().default('你好').description('问候语') })

export function apply(ctx: Ctx, config: { greeting: string }) {
  ctx.command({{COMMAND}}).action(async ({ session }) => {
    await session.send(config.greeting)
  })
}
