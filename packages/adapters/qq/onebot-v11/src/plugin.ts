import type { PluginContext } from '../../../../../src/types/plugin/ctx.ts'
import { oneBotAccountId } from '../../../../../src/core/config/state/onebot.ts'
import type { AdapterSpec } from '../../../../../src/types/adapter/adapter.ts'
import { createOneBotConnection } from './connection.ts'
import { faceService, stickerService } from '../../../../../src/core/message/media/sticker.ts'
import { createFaces } from './face/index.ts'
import { stickerSource } from './stickers.ts'
import { voiceSource } from './voice.ts'
import { qqVoiceData } from '../../voice.ts'
import { isAbsolute } from 'node:path'
import { chatNotice, oneBotNotice } from './notices.ts'
import { inboundOf, isMessageEvent } from './inbound.ts'
import type { OneBotBot } from './bot.ts'
import { createWarmup } from './warmup.ts'
import { registerOneBotPanel } from './panel.ts'
import { startNapukettoHost, type ManagedNapukettoHost } from './napuketto.ts'

import { Schema } from '../../../../../src/core/config/shape/schema.ts'

export interface Config {
  connectionMode?: 'external' | 'napuketto'
  napukettoAccountDir?: string
  expandForwards?: boolean
  imageTransport?: 'auto' | 'path' | 'upload'
  wsUrl: string
  httpEnabled?: boolean
  httpUrl: string
  wsToken: string
  httpToken: string
  selfId: string
}

export const kind = 'adapter'
export const reusable = true
export const reloadOnConfig = true
export const name = 'adapter-onebot'
export const usage =
  '手动添加时，填写机器人的 QQ 号和网关的**正向 WebSocket 地址**。网关设置了访问令牌时，请填写相同的令牌。'
export const config = Schema.object({
  connectionMode: Schema.union([
    Schema.const('external').title('外置 OneBot V11 服务（推荐）'),
    Schema.const('napuketto').title('内置扫码登录（Napuketto 实验性）'),
  ])
    .default('external')
    .title('接入方式')
    .description(
      '默认连接已有 OneBot V11 网关（NapCat / LLOneBot / Lagrange 等）；也可使用内置 Napuketto 实验性扫码模式。',
    ),
  selfId: Schema.string().title('机器人 QQ 号').description('填写后会核对网关当前登录的账号。'),
  wsUrl: Schema.string()
    .default('ws://127.0.0.1:3001')
    .description('OneBot WebSocket 地址（正向）'),
  wsToken: Schema.string().role('secret').description('WebSocket 访问令牌'),
  httpEnabled: Schema.boolean().default(false).description('使用 HTTP 接口'),
  httpUrl: Schema.string()
    .default('http://127.0.0.1:3000')
    .visibleWhen('httpEnabled')
    .description('HTTP 接口地址（可选）'),
  httpToken: Schema.string().visibleWhen('httpEnabled').role('secret').description('HTTP 访问令牌'),
  expandForwards: Schema.boolean().default(true).description('展开接收到的合并转发'),
  imageTransport: Schema.union([
    Schema.const('auto').title('自动'),
    Schema.const('path').title('优先发送路径'),
    Schema.const('upload').title('直接上传'),
  ])
    .default('auto')
    .title('本机图片投递方式')
    .description('自动沿用已有设置，默认先发送路径。网关无法读取本机目录时可选择直接上传。'),
  napukettoAccountDir: Schema.string()
    .default('')
    .hidden()
    .description('内置 Napuketto 账号目录标识'),
})

export function apply(ctx: PluginContext, config: Config) {
  let connection: ReturnType<typeof createOneBotConnection> | undefined
  let managedHost: ManagedNapukettoHost | undefined
  let activeConfig: Config = config.httpEnabled ? config : { ...config, httpUrl: '', httpToken: '' }
  if (!config.httpEnabled) config = { ...config, httpUrl: '', httpToken: '' }
  const botId = oneBotAccountId(
    ctx.instanceId,
    ctx.root.config.modules?.[name]?.legacyOneBotInstances,
  )
  const warmup = createWarmup(() => activeConfig.wsUrl, ctx.logger)
  registerOneBotPanel(
    ctx,
    () => activeConfig,
    () => connection,
    warmup,
    () => ({
      mode: activeConfig.connectionMode === 'napuketto' ? 'napuketto' : 'external',
      qr: managedHost?.latestQr() || '',
    }),
  )
  if (config.connectionMode !== 'napuketto' && !config.wsUrl) return
  ctx.setInterval(() => warmup.probe().catch(() => {}), 2000)
  const spec: AdapterSpec = {
    platform: 'qq',
    events: [
      'message-created',
      'message-deleted',
      'poke',
      'guild-added',
      'guild-removed',
      'guild-member-added',
      'guild-member-removed',
      'guild-member-updated',
      'guild-request',
      'guild-member-request',
      'friend-request',
      'friend-added',
    ],
    name,
    async connect(_, runtime) {
      let sn = 0
      managedHost?.stop()
      managedHost = undefined
      if (config.connectionMode === 'napuketto') {
        managedHost = await startNapukettoHost({
          selfId: config.selfId,
          wsUrl: config.wsUrl,
          wsToken: config.wsToken,
          accountDir: config.napukettoAccountDir,
          signal: runtime.signal,
          log: ctx.logger,
        })
        activeConfig = {
          ...config,
          wsUrl: managedHost.wsUrl,
          wsToken: managedHost.wsToken,
        }
      } else {
        activeConfig = config
      }
      const ready = Promise.withResolvers<OneBotBot>()
      const conn = createOneBotConnection({
        id: botId,
        expandForwards: activeConfig.expandForwards,
        imageByPath:
          activeConfig.imageTransport === 'upload'
            ? false
            : activeConfig.imageTransport === 'path' ||
              ctx.root.config.files?.imageByPath !== false,
        recordFile: async (source) =>
          ctx.silk &&
          (isAbsolute(source) || /^(?:file:|https?:\/\/|base64:\/\/|data:)/i.test(source))
            ? 'base64://' + (await qqVoiceData(ctx, source))
            : source,
        endpoint: () => activeConfig,
        expectedAccount: () => activeConfig.selfId || undefined,
        enabled: () => true,
        log: ctx.logger,
        onOnline(bot) {
          runtime.statusChanged?.()
          ready.resolve(bot)
        },
        onOffline: (_, reason) => runtime.statusChanged?.(reason),
        onReady: async () => ctx.emit('onebot/ready', ctx.instanceId),
        onState(state, detail) {
          warmup.state(state, detail)
          ctx.emit('onebot/connection', ctx.instanceId, state, detail)
          if (state === 'stopped')
            ready.reject(new Error(conn.wrongAccount ? '网关登录账号不匹配' : 'OneBot 连接已停止'))
        },
        onEvent(event) {
          if (isMessageEvent(event)) runtime.emitMessage({ ...inboundOf(event), sn: ++sn })
          else {
            const raw = event as {
              post_type?: string
              notice_type?: string
              tag?: string
              message?: string
            }
            if (raw.post_type === 'notice' && raw.notice_type === 'bot_offline')
              ctx.logger.warn(
                `QQ 账号离线${raw.tag ? '（' + String(raw.tag).slice(0, 100) + '）' : ''}${raw.message ? '：' + String(raw.message).slice(0, 300) : ''}`,
              )
            const notice = oneBotNotice(event, ++sn)
            if (notice) runtime.emitEvent?.(notice.type, notice)
            const chat = chatNotice(event)
            if (chat)
              runtime.emitEvent?.(
                'chat-notice',
                chat.action === 'poke'
                  ? {
                      ...chat,
                      resourceEvent: {
                        name: 'poke',
                        data: {
                          ...chat,
                          user: { id: chat.userId },
                          channel: { id: chat.channelId, type: chat.type === 'private' ? 1 : 0 },
                        },
                      },
                    }
                  : chat,
              )
            runtime.emitEvent?.('onebot', event)
          }
        },
      })
      connection = conn
      const expand = conn.bot.expandForwards
      if (config.expandForwards !== false)
        ctx.on('before-parse', async (draft) => {
          if (
            draft.platform !== 'qq' ||
            draft.botId !== botId ||
            !ctx.root.config.enabled ||
            ctx.root.config.debug ||
            !ctx.chat.canReadMedia(ctx.bots.get(botId, 'qq'), draft)
          )
            return
          draft.elements = await expand(draft.elements, draft.messageId)
        })
      ctx.provide(stickerService('qq', botId), stickerSource(conn))
      ctx.provide(faceService('qq', botId), createFaces({ bot: () => conn.bot, log: ctx.logger }))
      ctx.provide('voice-source/' + JSON.stringify(['qq', botId]), { open: voiceSource(conn.bot) })
      const cancel = () => {
        conn.client.stop()
        managedHost?.stop()
        managedHost = undefined
        ready.reject(new Error('OneBot 连接已停止'))
      }
      runtime.signal?.throwIfAborted()
      runtime.signal?.addEventListener('abort', cancel, { once: true })
      try {
        conn.client.start()
        return await ready.promise
      } catch (error) {
        cancel()
        throw error
      } finally {
        runtime.signal?.removeEventListener('abort', cancel)
      }
    },
    async disconnect() {
      connection?.client.stop()
      managedHost?.stop()
      managedHost = undefined
    },
  }
  const ready = ctx.adapter(spec, config).catch((error) => {
    if (error?.name !== 'AbortError') ctx.logger.warn('OneBot 连接结束', error.message)
  })
  ctx.on('dispose', () => {
    connection?.client.stop()
    managedHost?.stop()
    managedHost = undefined
  })
  return { ready }
}
