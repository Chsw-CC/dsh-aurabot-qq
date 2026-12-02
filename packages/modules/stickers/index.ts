import { stickerTools } from './tools.ts'
import { stickerPanel } from './panel.ts'
import { stickerLibraries } from './library.ts'
import type { BotLike } from '../../../src/types/adapter/bot.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'

export const name = '表情包'
export const usage = '按机器人账号收集和标注表情，再在聊天中使用该账号的表情包。'
export const version = '2.0.0'
export const description = '收集、标注和发送每个机器人账号自己的表情'
export const tab = 'stickers'

export function apply(ctx: PluginContext) {
  const libraries = stickerLibraries(ctx)
  stickerTools(ctx, libraries)
  stickerPanel(ctx, libraries)
  return {
    of: (bot: BotLike) => {
      // The chat hub passes its registry object. Use the plugin's view for every store lookup.
      const account = libraries.pick(bot.id, bot.platform, bot.selfId)
      return account ? libraries.of(account) : undefined
    },
    picture: (md5: string) => libraries.stores().map(store => store.picture(md5)).find(Boolean) ?? null,
    count: () => libraries.stores().reduce((sum, store) => sum + store.library().items.length, 0),
  }
}
