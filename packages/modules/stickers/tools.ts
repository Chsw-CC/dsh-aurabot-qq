import { canCollectSticker } from '../../../src/chat/policy/rules/sticker.ts'
import { readFileSync } from 'node:fs'
import {
  defineTool,
  int,
  str,
  toolResultSchema,
  type DefineToolOptions,
  type ToolArgs,
} from '../../../src/tools/index.ts'
import { fileLimitBytes } from '../../../src/core/message/media/limits.ts'
import { readSticker } from '../../../src/core/message/media/sticker.ts'
import { imageSize } from '../../../src/core/message/media/inspect.ts'
import type { stickerLibraries } from './library.ts'

export function stickerTools(ctx, libraries: ReturnType<typeof stickerLibraries>) {
  const hub = ctx.chat
  const resolvePainting = (chatId, ref): { path: string; prompt?: string } | null =>
    ctx.get('paintings')?.resolve(chatId, ref) ?? null
  ctx.tool(
    ({ chat, sessionId, target }) => {
      if (!target || chat.kind === 'system') return []
      const bot = ctx.bots.get(target.botId, target.platform)
      if (!bot?.selfId || !libraries.live(bot, bot.selfId)) return []
      const self = bot.selfId

      function accountForCall() {
        const account = libraries.pick(target.botId, target.platform, self)
        if (!account || !libraries.live(account, self)) return
        const store = libraries.of(account)
        const connection = libraries.source(account)
        const currentAccount = () =>
          libraries.live(account, self) &&
          libraries.of(account) === store &&
          (!connection || connection.active())
        return { account, store, connection, currentAccount }
      }
      function accountTool(
        spec: Omit<DefineToolOptions, 'execute'> & {
          execute(args: ToolArgs, account: NonNullable<ReturnType<typeof accountForCall>>): unknown
        },
      ) {
        return defineTool({
          ...spec,
          execute(args) {
            const account = accountForCall()
            return account ? spec.execute(args, account) : { ok: false, message: '接收账号已改变' }
          },
        })
      }
      const current = chat.chatId
      const canCollect = (userId: string, manual = false) =>
        canCollectSticker(
          ctx.root.config,
          { kind: chat.kind, userId, platform: bot.platform, botId: bot.id },
          manual,
        )
      const tools = [
        ...(ctx.root.config.stickers.enabled && bot.supports('image', target.type)
          ? [
              accountTool({
                name: 'send_sticker',
                description:
                  '在当前聊天里发一张表情包。name 写表情的名字或情绪（如「委屈」「开心」「早晚安」），会在表情库里模糊匹配。一般直接在回复里写 <sticker name="名字"/> 就行，这个工具用于回复之外单独补发。',
                properties: { name: str('表情名字或情绪关键词') },
                required: ['name'],
                execute: async ({ name }, { account }) => {
                  if (!account.supports('image', target.type))
                    return { ok: false, message: '目标会话不支持发送表情图片。' }
                  const ok = await hub.sendSticker(current, String(name || ''))
                  return ok
                    ? { ok: true, message: '发了' }
                    : { ok: false, message: '表情库里没找到合适的' }
                },
              }),
            ]
          : []),
        accountTool({
          name: 'list_stickers',
          outputSchema: toolResultSchema({
            count: int('库内表情总数'),
            items: {
              type: 'array',
              description: '匹配的表情名和标签',
              items: {
                type: 'object',
                properties: {
                  name: str('表情名'),
                  tags: { type: 'array', items: { type: 'string' } },
                },
              },
            },
          }),
          description:
            '看看表情库里有哪些表情（名字和标签），挑表情前可以先看。每个人都可以按名字或标签查询当前机器人的表情库。',
          properties: { query: str('可选，按名字/标签筛选') },
          execute: async ({ query }, { store }) => {
            const items = store.library().items
            const q = String(query || '').trim()
            const hit = (
              q
                ? items.filter(
                    (i) => (i.name || '').includes(q) || (i.tags || []).some((t) => t.includes(q)),
                  )
                : items
            ).slice(-60)
            return {
              ok: true,
              count: items.length,
              message: hit.length
                ? hit
                    .map(
                      (i) =>
                        `${i.name || '未命名'}${i.tags?.length ? '（' + i.tags.join('/') + '）' : ''}`,
                    )
                    .join('、')
                : '没有符合的表情',
              items: hit.map((i) => ({ name: i.name, tags: i.tags })),
            }
          },
        }),
      ]

      const saveProperties = {
        index: int('从 1 开始，选最近一条含表情消息中的第几张。自主收藏时用，默认选第 1 张'),
        latest_image: {
          type: 'boolean' as const,
          description:
            '对方明确要求把普通图片当表情时，选择最近一张近方形、最长边不超过 1024 像素的图',
        },
        painting: str('当前聊天的画作编号，如 #1'),
        name: str('表情备注（最多 12 字）'),
        tags: {
          type: 'array' as const,
          items: { type: 'string' as const },
          description: '最多三个标签',
        },
      }
      function saveTool(legacy: boolean) {
        return accountTool({
          name: legacy ? 'collect_sticker' : 'save_sticker',
          description: legacy
            ? '旧版自主收藏入口'
            : '收藏到当前机器人的表情库。主人让你存刚发的图片或表情时可只填备注。自主挑选聊天里的表情时填 index，按要求挑普通图片时填 latest_image，收藏自己的画作时填 painting。',
          properties: saveProperties,
          async execute(args, { store, connection, currentAccount }) {
            if (Object.keys(args).some((key) => !Object.hasOwn(saveProperties, key)))
              return {
                ok: false,
                message: '请直接在聊天里发送图片或表情，或指定当前聊天的画作编号',
              }
            const { index, latest_image, painting, name, tags } = args
            const selectors = [index !== undefined, latest_image === true, painting !== undefined]
            if (selectors.filter(Boolean).length > 1)
              return { ok: false, message: '请只选一种图片来源' }
            if (index !== undefined && !(Number.isSafeInteger(index) && Number(index) >= 1))
              return { ok: false, message: '表情编号从 1 开始' }
            if (latest_image !== undefined && typeof latest_image !== 'boolean')
              return { ok: false, message: 'latest_image 需要布尔值' }
            const autonomous = legacy || index !== undefined || latest_image === true
            const ownerRequired = !autonomous && !painting
            const authorized = () => !ownerRequired || ctx.turnFromOwner(sessionId)
            if (!authorized()) return { ok: false, message: '只有主人能让我直接保存最近的图片' }
            let element, sender, buf: Buffer
            if (painting !== undefined) {
              if (!/^#?\d{1,2}$/.test(String(painting)))
                return { ok: false, message: '请使用当前聊天的画作编号，如 #1' }
              const p = resolvePainting(current, painting)
              if (!p) return { ok: false, message: '找不到画作 ' + painting + '（编号可能已过期）' }
              try {
                buf = readFileSync(p.path)
              } catch (error) {
                return { ok: false, message: '这张画的文件读不到了：' + error.message }
              }
            } else {
              const recent = hub.recentImages(current)
              let pick
              if (latest_image === true) {
                pick = recent.findLast((item) => !item.sticker)
              } else if (autonomous) {
                const stickers = recent.filter((item) => item.sticker)
                const last = stickers.at(-1)
                pick =
                  last &&
                  stickers.filter((item) =>
                    last.messageId ? item.messageId === last.messageId : item.at === last.at,
                  )[Number(index ?? 1) - 1]
              } else {
                const eligible = recent.filter((item) => canCollect(item.userId, true))
                pick =
                  eligible.findLast(
                    (item) =>
                      ctx.services.get('identity-directory')?.level({
                        kind: 'user',
                        id: item.userId,
                        platform: bot.platform,
                        botId: bot.id,
                      }) >= 4,
                  ) ?? eligible.at(-1)
              }
              if (!pick || !canCollect(pick.userId, !autonomous))
                return {
                  ok: false,
                  message: '最近半小时这个聊天里没有符合收藏来源的图片或表情，请直接把图片发过来',
                }
              element = pick.element
              sender = pick.userId
              if (element?.type !== 'image') return { ok: false, message: '需要聊天中的图片或表情' }
              try {
                buf = await readSticker(element, fileLimitBytes(ctx.root.config), connection)
              } catch (error) {
                return { ok: false, message: '这张表情下载失败了：' + error.message }
              }
              if (latest_image === true) {
                const { width, height } = imageSize(buf)
                if (
                  !(width / height >= 0.75 && width / height <= 4 / 3) ||
                  Math.max(width, height) > 1024
                )
                  return {
                    ok: false,
                    message: '普通图片需要近方形且最长边不超过 1024 像素才能作为表情收藏',
                  }
              }
            }
            if (!currentAccount() || !authorized() || (sender && !canCollect(sender, !autonomous)))
              return { ok: false, message: '接收账号或权限已改变' }
            const r = await store.addFromBuffer(buf, {
              name: String(name || '')
                .trim()
                .slice(0, 12),
              tags: Array.isArray(tags)
                ? tags.filter((tag) => typeof tag === 'string').slice(0, 3)
                : [],
              from: painting ? 'painting' : autonomous ? current : 'tool',
              element,
            })
            if (!r.ok) return { ok: false, message: r.reason || '没存成' }
            return {
              ok: true,
              message:
                (r.existed ? '库里已经有这张了' : '存好了') +
                '「' +
                (r.item.name || '未命名') +
                '」',
            }
          },
        })
      }
      tools.push(Object.assign(saveTool(false), { legacyTools: [saveTool(true)] }))
      if (libraries.source(bot)?.list)
        tools.push(
          accountTool({
            name: 'import_stickers',
            outputSchema: toolResultSchema({
              added: int('新导入数'),
              existed: int('已存在数'),
              failed: int('下载或导入失败数'),
              total: int('平台收藏总数'),
            }),
            description:
              '把账号收藏里已有的表情全部导进表情库（已经有的跳过），之后就能用 <sticker name="名字"/> 发它们。主人让你「导入收藏的表情」「同步一下收藏的表情」时用。',
            execute: async (_args, { store }) => {
              if (!ctx.turnFromOwner(sessionId))
                return { ok: false, message: '只有主人能让我导入收藏的表情' }
              return store.importFavorites()
            },
          }),
        )

      return tools
    },
    ['send_sticker', 'list_stickers', 'save_sticker', 'import_stickers'],
  )
}
