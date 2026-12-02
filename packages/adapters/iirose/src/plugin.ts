import { createHash, randomInt } from 'node:crypto'
import { gzipSync, unzipSync } from 'node:zlib'
import { h } from '../../../../src/core/message/element/element.ts'
import type { Element } from '../../../../src/types/core/element.ts'
import type { Message } from '../../../../src/types/adapter/bot.ts'
import { Schema } from '../../../../src/core/config/shape/schema.ts'
import { MessagingBot, fallback, subscribe } from '../../messaging.ts'
import type { PluginContext } from '../../../../src/types/plugin/ctx.ts'

export const name = 'adapter-iirose'
export const usage = '填写蔷薇花园账号的用户名、UID 和密码，再指定初始登录房间。加密房间还需填写房间密码。'
export const kind = 'adapter'
export const reusable = true
export const reloadOnConfig = true
export const config = Schema.object({
  usename: Schema.string().required().description('蔷薇花园用户名'),
  uid: Schema.string().required().description('账号 UID'),
  password: Schema.string().required().role('secret'),
  roomId: Schema.string().required().description('初始登录房间'),
  roomPassword: Schema.string().role('secret'),
  botStatus: Schema.union('n0123456789abcdef'.split('')).default('n'),
  signature: Schema.string().default('Powered by AuraBot'),
  color: Schema.string().default('#311fba').role('color'),
  keepAliveEnable: Schema.boolean().default(true),
  loginRequestTimeout: Schema.number().default(60),
  timeout: Schema.number().min(1000).max(30000).default(15000).description('WebSocket 握手超时（毫秒）'),
  maxRetryInterval: Schema.number().default(30),
  silentRetry: Schema.boolean().default(true).description('重连时减少日志'),
  debugMode: Schema.boolean().default(false).description('记录连接状态'),
  sessionCacheSize: Schema.natural().min(50).max(1000).default(500),
  onlyHangUpMode: Schema.boolean().default(false).description('只接收消息'),
})
function bubbleColor(input: string) {
  const match = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/i.exec(input)
  return match
    ? match
        .slice(1, 4)
        .map((n) => Math.min(255, +n).toString(16).padStart(2, '0'))
        .join('')
    : input.replace(/^#/, '')
}
const md5 = (s: string) => createHash('md5').update(s).digest('hex')
function frame(text: string) {
  const bytes = Buffer.from(text)
  return bytes.length > 256 ? Buffer.concat([Buffer.from([1]), gzipSync(bytes)]) : bytes
}
const markup = (s: string) => s.trim().replace(/^\[(?:@|_)(\w+)(?:@|_)\]$/, '$1')
function render(element: Element) {
  const url = String(element.attrs.url || element.attrs.src || '')
  if (['img', 'image', 'video'].includes(element.type) && /^https?:\/\//i.test(url)) {
    return '[' + url.replace(/#e$/, '') + (element.type === 'video' ? '' : '#e') + ']'
  }
  if (element.type === 'at' && element.attrs.name) return '[*' + element.attrs.name + '*]'
  return fallback(element)
}

class RoseBot extends MessagingBot {
  readonly messages = new Map<string, Message>()
  async getMessage(channel: string, id: string) {
    const message = this.messages.get(id)
    if (!message || message.channelId !== channel.replace(/^(private|group):/, ''))
      throw Error('消息不在当前会话的缓存中')
    return message
  }
}

export async function apply(ctx: PluginContext, cfg) {
  if (!cfg.password || !cfg.usename || !cfg.uid || !cfg.roomId) return
  const controller = new AbortController()
  ctx.on('dispose', () => controller.abort())
  await ctx.adapter(
    {
      name,
      platform: 'iirose',
      async connect(_, runtime) {
        const uid = markup(cfg.uid).toLowerCase(),
          room = markup(cfg.roomId)
        let send: (data: Uint8Array) => void
        const username = String(cfg.usename)
          .trim()
          .replace(/^\[\*([\s\S]+)\*\]$/, '$1')
        const bot = new RoseBot(
          'iirose',
          ctx.instanceId,
          uid,
          username,
          ['text', 'at', 'image', 'video'],
          async (id, direct, elements) => {
            if (cfg.onlyHangUpMode) return { skipped: true }
            if (!direct && !id.startsWith('private:') && id.replace(/^group:/, '') !== room)
              throw Error('机器人不在目标房间')
            const msgId = String(randomInt(1e11, 1e12))
            direct ||= id.startsWith('private:')
            const m = elements
              .map(render)
              .join('')
              .replaceAll('&', '&amp;')
              .replaceAll('<', '&lt;')
              .replaceAll('>', '&gt;')
            send(
              frame(
                JSON.stringify({
                  m,
                  i: msgId,
                  mc: bubbleColor(cfg.color),
                  ...(direct && { g: id.replace(/^private:/, '') }),
                }),
              ),
            )
            return { id: msgId }
          },
        )
        let node = 0
        send = await subscribe(
          runtime.signal ? AbortSignal.any([controller.signal, runtime.signal]) : controller.signal,
          bot,
          () => 'wss://' + ['m1', 'm8', 'm9'][node++ % 3] + '.iirose.com:443',
          (ws) =>
            ws.send(
              frame(
                '*' +
                  JSON.stringify({
                    r: room,
                    n: username,
                    p: /^[a-f0-9]{32}$/i.test(cfg.password) ? cfg.password : md5(cfg.password),
                    st: cfg.botStatus,
                    mo: cfg.signature,
                    mb: '',
                    mu: '01',
                    rp: cfg.roomPassword || '',
                    fp: '@' + md5(username),
                  }),
              ),
            ),
          (raw, ready) => {
            const buf = Buffer.from(raw)
            const text = (
              buf[0] === 1 ? unzipSync(buf.subarray(1), { maxOutputLength: 16 * 1024 * 1024 }) : buf
            ).toString()
            if (/^%\*"(?:[012456x]|n0)/.test(text))
              throw Error(
                '蔷薇登录被拒绝：' +
                  ({
                    '0': '用户名被占用',
                    '1': '用户名不存在',
                    '2': '密码错误',
                    '4': '今日登录次数已达上限',
                    '5': '房间密码错误',
                    '6': '房间不存在或无法进入',
                    x: '账号被封禁',
                    n: '房间不允许进入',
                  }[text[3]] || '未知状态'),
              )
            if (text.startsWith('%')) {
              ready()
              return
            }
            const direct = text.startsWith('""')
            if (!text.startsWith('"')) return
            const rows = text.slice(direct ? 2 : 1).split('<')
            // 多条拼接的是房间历史记录。
            if (rows.length !== 1) return
            const f = rows[0].split('>')
            const from = f[direct ? 1 : 8]?.toLowerCase()
            if (f.length !== 11 || !/^\d+$/.test(f[0]) || !from || from === uid) return
            const channelId = direct ? from : room
            const content = f[direct ? 4 : 3]
              .replaceAll('&lt;', '<')
              .replaceAll('&gt;', '>')
              .replaceAll('&amp;', '&')
            const elements = content
              .split(/(\[https?:\/\/[^\]\s]+#e\])/)
              .filter(Boolean)
              .map((part) =>
                part.startsWith('[http') && part.endsWith('#e]') ? h.image(part.slice(1, -3)) : h.text(part),
              )
            const timestamp = Number(f[0]) * 1000
            bot.messages.set(f[10], {
              id: f[10],
              channelId,
              userId: from,
              userName: f[2],
              content,
              elements,
              createdAt: timestamp,
            })
            if (bot.messages.size > cfg.sessionCacheSize) bot.messages.delete(bot.messages.keys().next().value!)
            runtime.emitMessage({
              type: direct ? 'private' : 'group',
              channelId,
              userId: from,
              userName: f[2],
              messageId: f[10],
              timestamp,
              content,
              elements,
            })
          },
          () => {
            if (cfg.debugMode || (!cfg.silentRetry && bot.status === 'offline'))
              runtime.log?.('蔷薇连接状态：' + bot.status)
            runtime.statusChanged?.()
          },
          cfg.loginRequestTimeout * 1000,
          cfg.maxRetryInterval * 60000,
          cfg.keepAliveEnable ? (ws) => ws.send(new Uint8Array()) : undefined,
          3,
          cfg.timeout || 15000,
        )
        return bot
      },
      async disconnect() {
        controller.abort()
      },
    },
    cfg,
  )
}
