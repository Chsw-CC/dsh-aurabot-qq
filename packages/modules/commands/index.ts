import { roomKey } from '../../../src/core/bot/room.ts'
import { Schema } from '../../../src/core/config/shape/schema.ts'
import { ownerAuthorizationRevision } from '../../../src/core/config/index.ts'
import { modelReasoning } from '../../../src/core/llm/index.ts'
import type { SessionLike } from '../../../src/types/core/session.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { createMutes } from './mutes.ts'
import { BUILTIN, runBuiltin, SENSITIVE, type ChatRef } from './table.ts'

export const name = '主人命令'

export const version = '2.0.0'

export const description = '/status、/silent、/remember 等主人命令；默认关闭，插件自己的 ctx.command 不受影响'

export const Config = Schema.object({
  registerCommands: Schema.boolean().default(true).description('注册主人命令'),
})

function chatOf(session: SessionLike): ChatRef {
  const kind = session.isPrivate ? 'private' : 'group'
  const id = session.isPrivate ? session.userId : session.channelId
  return {
    kind,
    chatId: roomKey({ platform: session.platform, botId: session.bot.id, type: kind, id }),
    groupId: session.isPrivate ? '' : session.channelId,
    userId: session.userId,
    platform: session.platform,
    botId: session.bot.id,
    nickname: session.userName,
  }
}

export function apply(ctx: PluginContext) {
  const mutes = createMutes()
  ctx.provide('mutes', mutes)
  for (const item of BUILTIN) {
    const command = SENSITIVE.has(item.name) ? ctx.private().command(item.name + ' [arg:text]') : ctx.command(item.name + ' [arg:text]')
    command.alias(...item.aliases).description(item.description).authority(5).action(async ({ session, args }) => {
      const chat = chatOf(session as SessionLike)
      const revision = ownerAuthorizationRevision(ctx.root.config)
      const owner = ctx.isOwner(session as SessionLike)
      let reply
      try { reply = await runBuiltin(item.name, args, chat, {
        getConfig: ctx.root.read,
        setConfig: (next) => ctx.root.update(next),
        mutes,
        chat: ctx.chat,
        mood: ctx.get('mood'),
        memory: ctx.get('memory'),
        bot: () => (session as SessionLike).bot,
        commands: () => ctx.commands(session as SessionLike),
        ownerStillCurrent: () => owner && ctx.isOwner(session as SessionLike) && ownerAuthorizationRevision(ctx.root.config) === revision,
        reasoningFor: (provider, model) => modelReasoning(ctx.harness, provider, model, { refresh: true }),
        log: ctx.logger,
      }) } catch (error) {
        ctx.logger.warn(`执行命令 /${item.name} 出错：`, SENSITIVE.has(item.name) ? '（敏感命令，详情略）' : error?.message)
        reply = '命令没执行成功，请先查看当前状态再决定是否重试；详细原因请主人查看本机日志。'
      }
      if (reply) await session.send(reply)
    })
  }
}
