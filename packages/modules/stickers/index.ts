import { stickerTools } from './tools.ts'
import { stickerPanel } from './panel.ts'
import { stickerLibraries } from './library.ts'
import type { BotLike } from '../../../src/types/adapter/bot.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'

export const name = '表情包'
export const version = '2.0.0'
export const description = '收集、标注和发送每个机器人账号自己的表情'
export const tab = 'stickers'

export function apply(ctx: PluginContext) {
  const libraries = stickerLibraries(ctx)
  stickerTools(ctx, libraries)
  stickerPanel(ctx, libraries)
  return {
    testService(account) {
      const bot = account && ctx.bots.get(account.botId, account.platform)
      if (!bot?.selfId || bot.selfId !== account.selfId) throw Error('请选择当前机器人账号。')
      const store = libraries.of(bot)
      if (!store.library().items.some(item => store.elementFor(item))) throw Error('此账号的表情库没有可发送的图片，请先上传一张表情。')
    },
    of: (bot: BotLike) => libraries.of(bot),
    picture: (md5: string) => libraries.stores().map(store => store.picture(md5)).find(Boolean) ?? null,
    count: () => libraries.stores().reduce((sum, store) => sum + store.library().items.length, 0),
  }
}
