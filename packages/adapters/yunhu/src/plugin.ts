import { setTimeout as delay } from 'node:timers/promises'
import { createHash, randomUUID } from 'node:crypto'
import { Schema } from '../../../../src/core/config/shape/schema.ts'
import { h } from '../../../../src/core/message/element/element.ts'
import { MessagingBot, fallback, mediaBlob, subscribe } from '../../messaging.ts'
import type { PluginContext } from '../../../../src/types/plugin/ctx.ts'

export const name = 'adapter-yunhu'
export const usage = '填写云湖机器人 Token，选择 WebSocket 或 Webhook 接收消息。使用 Webhook 时，为每个账号设置独立的回调路径。'
export const kind = 'adapter'
export const reusable = true
export const reloadOnConfig = true
export const config = Schema.object({
  token: Schema.string().required().role('secret'),
  type: Schema.union(['websocket', 'webhook']).default('websocket'),
  path: Schema.string().default('/yunhu').description('Webhook 接收路径，每个账号分别设置'),
  webhookKey: Schema.string().role('secret').description('Webhook 模式在回调地址附上 ?key=此密钥'),
  serverPath: Schema.string().default('wss://ws.jwzhd.com/subscribe'),
  endpoint: Schema.string().default('https://chat-go.jwzhd.com/open-apis/v1'),
  mixedMediaFormat: Schema.union(['html-webproxy', 'html', 'markdown'])
    .default('html-webproxy')
    .description('图文混合消息格式'),
  HTML_max_width: Schema.number().min(0).max(100).default(30).description('HTML 图片最大宽度（百分比）'),
  enableStream: Schema.boolean().default(false).description('流式发送文本'),
  streamDuration: Schema.number().min(1).max(10).default(2).description('流式发送时长（秒）'),
  maxRetries: Schema.natural().min(1).max(10).default(3).description('读取机器人资料的最大尝试次数'),
  resourceEndpoint: Schema.string().default('https://chat-img.jwznb.com/'),
  resourceVideoEndpoint: Schema.string().default('https://chat-video1.jwznb.com/'),
  resourceAudioEndpoint: Schema.string().default('https://chat-audio1.jwznb.com/'),
  resourceFileEndpoint: Schema.string().default('https://chat-file.jwznb.com/'),
  externalMediaProxyBaseUrl: Schema.string()
    .default('https://yunhu.zhyxulei.top/')
    .description('A2UI 音频资源代理'),
  uploadTimeout: Schema.number().default(120),
})
export async function apply(ctx: PluginContext, cfg) {
  if (!cfg.token) return
  const controller = new AbortController()
  ctx.on('dispose', () => controller.abort())
  let signal = controller.signal
  const deadline = () => AbortSignal.any([signal, AbortSignal.timeout(cfg.uploadTimeout * 1000)])
  async function api(path: string, body?: any) {
    const url = new URL(cfg.endpoint.replace(/\/$/, '') + '/' + path)
    url.searchParams.set('token', cfg.token)
    const form = body instanceof FormData
    const res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: body && !form ? { 'content-type': 'application/json' } : {},
      body: form ? body : JSON.stringify(body),
      redirect: 'error',
      signal: deadline(),
    })
    const data = (await res.json()) as { code: number; data: any }
    if (!res.ok || data.code !== 1) throw Error('云湖 API ' + path + ' 失败 (' + data.code + ')')
    return data.data
  }
  await ctx.adapter(
    {
      name,
      platform: 'yunhu',
      async connect(_, runtime) {
        signal = runtime.signal ? AbortSignal.any([controller.signal, runtime.signal]) : controller.signal
        let self
        for (let attempt = 1; ; attempt++) {
          try {
            self = await api('bot/info')
            break
          } catch (error) {
            if (!(error instanceof TypeError) || attempt >= (cfg.maxRetries || 3)) throw error
            await delay(500 * attempt, undefined, { signal })
          }
        }
        if (!self?.botId) throw Error('云湖未返回机器人 ID')
        const bot = new MessagingBot(
          'yunhu',
          ctx.instanceId,
          String(self.botId),
          self.nickname,
          ['text', 'image', 'voice'],
          async (id, direct, elements) => {
            direct ||= id.startsWith('private:')
            const recvId = id.replace(direct ? /^private:/ : /^group:/, '')
            let last
            async function send(contentType: string, content: object) {
              last = await api('bot/send', { recvId, recvType: direct ? 'user' : 'group', contentType, content })
            }
            const mixed =
              elements.some((e) => e.type === 'image' || e.type === 'img') &&
              elements.some((e) => e.type === 'text') &&
              elements.every((e) => ['text', 'img', 'image'].includes(e.type))
            const markdown = cfg.mixedMediaFormat === 'markdown'
            const escapeHtml = (value: string) =>
              value
                .replaceAll('&', '&amp;')
                .replaceAll('"', '&quot;')
                .replaceAll('<', '&lt;')
                .replaceAll('>', '&gt;')
            let text = ''
            async function flush() {
              if (!text) return
              if (mixed) await send(markdown ? 'markdown' : 'html', { text })
              else if (!cfg.enableStream) await send('text', { text })
              else {
                const url = new URL(cfg.endpoint.replace(/\/$/, '') + '/bot/send-stream')
                url.search = new URLSearchParams({
                  token: cfg.token,
                  recvId,
                  recvType: direct ? 'user' : 'group',
                  contentType: 'text',
                }).toString()
                const chars = Array.from(text)
                const chunkSize = Math.ceil(chars.length / 40)
                const lifetime = deadline()
                async function* chunks() {
                  for (let i = 0; i < chars.length; i += chunkSize) {
                    if (i)
                      await delay((cfg.streamDuration * 1000 * chunkSize) / chars.length, undefined, {
                        signal: lifetime,
                      })
                    yield Buffer.from(chars.slice(i, i + chunkSize).join(''))
                  }
                }
                const response = await fetch(url, {
                  method: 'POST',
                  headers: { 'content-type': 'text/plain' },
                  redirect: 'error',
                  body: chunks(),
                  duplex: 'half',
                  signal: lifetime,
                })
                const result = (await response.json()) as { code: number; data: unknown }
                if (!response.ok || result.code !== 1) throw Error('云湖流式发送失败')
                last = result.data
              }
              text = ''
            }
            for (const e of elements) {
              const image = e.type === 'image' || e.type === 'img'
              if (!image && !['audio', 'voice'].includes(e.type)) {
                text += mixed && !markdown ? escapeHtml(fallback(e)).replaceAll('\n', '<br>') : fallback(e)
                continue
              }
              const src = String(e.attrs.url || e.attrs.src || e.attrs.file || '')
              if (!src) {
                text += mixed && !markdown ? escapeHtml(fallback(e)).replaceAll('\n', '<br>') : fallback(e)
                continue
              }
              if (!mixed) await flush()
              let media = src
              if (image || !/^https?:\/\//i.test(src)) {
                const blob = await mediaBlob(src, deadline(), !image)
                const ext =
                  { 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'image/jpeg': 'jpg' }[blob.type] ||
                  blob.type.split('/')[1]?.replace(/[^a-z0-9]/gi, '') ||
                  'bin'
                const form = new FormData()
                form.append(image ? 'image' : 'file', blob, 'media.' + ext)
                const uploaded = await api(image ? 'image/upload' : 'file/upload', form)
                if (image && !mixed) {
                  await send('image', { imageKey: uploaded.imageKey })
                  continue
                }
                const hash = createHash('md5')
                  .update(Buffer.from(await blob.arrayBuffer()))
                  .digest('hex')
                const proxy = new URL(cfg.externalMediaProxyBaseUrl)
                const original = new URL(hash + '.' + ext, image ? cfg.resourceEndpoint : cfg.resourceFileEndpoint)
                  .href
                proxy.searchParams.set('url', original)
                media = proxy.href
                if (image) {
                  const src = cfg.mixedMediaFormat === 'html' ? original : proxy.href
                  const tag = '<img src="' + escapeHtml(src) + '" style="max-width:' + cfg.HTML_max_width + '%">'
                  text += markdown
                    ? '![](' + src.replaceAll(')', '%29') + ')'
                    : cfg.mixedMediaFormat === 'html'
                      ? tag
                      : '<a href="' + escapeHtml(src) + '">' + tag + '</a>'
                  continue
                }
              }
              const surfaceId = randomUUID()
              const frames = [
                {
                  createSurface: {
                    surfaceId,
                    catalogId: 'https://a2ui.org/specification/v0_9/basic_catalog.json',
                    sendDataModel: true,
                  },
                },
                {
                  updateComponents: {
                    surfaceId,
                    components: [
                      { id: 'root', component: 'Column', children: ['player'] },
                      { id: 'player', component: 'AudioPlayer', url: media, description: '语音' },
                    ],
                  },
                },
              ]
              await send('a2ui', {
                text: frames
                  .map((f) => '\x60\x60\x60json\n' + JSON.stringify({ version: 'v0.9', ...f }) + '\n\x60\x60\x60')
                  .join('\n\n'),
              })
            }
            await flush()
            return { id: last?.messageInfo?.msgId }
          },
        )
        function dispatch(event) {
          if (!['message.receive.normal', 'message.receive.instruction'].includes(event.header?.eventType)) return
          const { sender, message, chat } = event.event
          if (String(sender.senderId) === bot.selfId) return
          const direct = message.chatType === 'bot'
          const content = message.content
          const elements = []
          if (message.commandName) elements.push(h.text('/' + message.commandName + ' '))
          if (content.text) elements.push(h.text(content.text))
          const proxied = (value: string, base: string) => {
            const url = new URL(value, base)
            if (!['http:', 'https:'].includes(url.protocol)) throw Error('无效的资源地址')
            const proxy = new URL(cfg.externalMediaProxyBaseUrl)
            proxy.searchParams.set('url', url.href)
            return proxy.href
          }
          if (content.imageUrl || content.imageName)
            elements.push(h.image(proxied(content.imageUrl || content.imageName, cfg.resourceEndpoint)))
          if (content.audioUrl) elements.push(h.voice(proxied(content.audioUrl, cfg.resourceAudioEndpoint)))
          if (content.videoUrl) elements.push(h.video(proxied(content.videoUrl, cfg.resourceVideoEndpoint)))
          if (content.fileUrl || content.fileKey)
            elements.push(
              h.file(proxied(content.fileUrl || content.fileKey, cfg.resourceFileEndpoint), content.fileName),
            )
          if (!elements.length) return
          runtime.emitMessage({
            type: direct ? 'private' : 'group',
            channelId: String(direct ? sender.senderId : chat.chatId),
            userId: String(sender.senderId),
            userName: sender.senderNickname,
            messageId: message.msgId,
            timestamp: message.sendTime,
            elements,
          })
        }
        if (cfg.type === 'webhook') {
          if (!cfg.webhookKey || !cfg.path?.startsWith('/')) throw Error('请填写 Webhook 路径和回调密钥')
          const remove = ctx.server.post(
            cfg.path,
            async (req, res) => {
              if (ctx.server.query(req).key !== cfg.webhookKey) return ctx.server.send(res, 403, { code: 403 })
              dispatch(await ctx.server.body(req))
              return { code: 0, message: 'success' }
            },
            { access: null },
          )
          signal.addEventListener('abort', remove, { once: true })
        } else {
          await subscribe(
            signal,
            bot,
            () => {
              const url = new URL(cfg.serverPath)
              url.searchParams.set('token', cfg.token)
              return url.href
            },
            (_, ready) => ready(),
            (raw) => dispatch(JSON.parse(typeof raw === 'string' ? raw : Buffer.from(raw).toString())),
            () => runtime.statusChanged?.(),
          )
        }
        return bot
      },
      async disconnect() {
        controller.abort()
      },
    },
    cfg,
  )
}
