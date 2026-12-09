import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { Schema } from '../../../../src/core/config/shape/schema.ts'
import { h } from '../../../../src/core/message/element/element.ts'
import { MessagingBot, fallback, mediaBlob } from '../../messaging.ts'
import type { PluginContext } from '../../../../src/types/plugin/ctx.ts'

import type { Capability, Message, MessageQuery } from '../../../../src/types/adapter/bot.ts'
import { unreadDirectMessages } from './dm.ts'
import { biliNative } from './native.ts'
import { commentChannel, parseResponse, videoChannel } from './comments.ts'
import { readSession, sessionFile } from './session.ts'

export const name = 'adapter-bilibili'
export const usage = '在控制台扫码登录哔哩哔哩账号，再设置消息和评论通知的轮询间隔。'
export const kind = 'adapter'
export const reusable = true
export const reloadOnConfig = true
export const config = Schema.object({
  selfId: Schema.string().hidden().description('扫码登录的 UID'),
  pollInterval: Schema.number().min(1000).max(60000).default(3000),
  commentPollInterval: Schema.number()
    .min(10)
    .max(300)
    .default(30)
    .description('视频评论通知轮询间隔（秒）'),
  requestTimeout: Schema.number().min(3000).max(30000).default(10000),
  maxCacheSize: Schema.natural().min(100).max(10000).default(1000),
  ignoreOfflineMessages: Schema.boolean().default(true),
  nestedblocked: Schema.object({
    blockedUids: Schema.array(
      Schema.object({ name: Schema.string(), uid: Schema.string() }),
    ).default([]),
  }).description('私信屏蔽名单'),
  pollFailureThreshold: Schema.natural().min(1).default(10),
  pollAutoShutdownThreshold: Schema.natural().min(1).default(30),
})

const api = 'https://api.bilibili.com'
const im = 'https://api.vc.bilibili.com'
const mix = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28,
  14, 39, 12, 38, 41, 13,
]

function privateUid(target: string) {
  const id = target.replace(/^private:/, '')
  if (!/^\d+$/.test(id)) throw Error('哔哩哔哩私信需要用户 UID')
  return id
}

function directMessage(row, partner: string): Message | undefined {
  let body
  try {
    body = typeof row.content === 'string' ? parseResponse(row.content) : row.content
  } catch {
    return
  }
  const type = Number(row.msg_type)
  if (!body || type === 5 || row.msg_status === 1) return
  const text = typeof body === 'string' ? body : (body.content ?? body.title ?? body.text)
  if (type === 2 && !body.url) return
  const content =
    typeof text === 'string' ? text : type === 2 ? '' : '[哔哩哔哩消息类型 ' + type + ']'
  return {
    channelId: partner,
    id: String(row.msg_key),
    userId: String(row.sender_uid),
    content,
    elements: type === 2 ? [h.image(body.url)] : [h.text(content)],
    createdAt: row.timestamp * 1000,
  }
}

class BilibiliBot extends MessagingBot {
  supports(cap: Capability, type?: 'private' | 'group' | 'channel') {
    if (type === 'channel') return cap === 'text' || cap === 'quote'
    return super.supports(cap)
  }
  history: (id: string, query: MessageQuery) => Promise<Message[]>
  async getMessageList(channel: string, query: MessageQuery = {}) {
    if (videoChannel(channel)) return super.getMessageList(channel, query)
    return this.history(privateUid(channel), query)
  }
  native: ReturnType<typeof biliNative>
  recall: (id: string, messageId: string) => Promise<unknown>
  dm = new Map<string, import('../../../../src/types/adapter/bot.ts').Message>()
  async internal<T>(action: string, params = {}): Promise<T> {
    return this.native(action, params)
  }
  async getUser(id: string) {
    const uid = privateUid(id)
    const info = await this.internal<any>('getUserInfo', { uid })
    if (!info) throw Error('未找到哔哩哔哩用户')
    return { id: uid, name: info.name ?? info.uname, avatar: info.face }
  }
  async createDirectChannel(id: string) {
    return { id: privateUid(id), type: 'direct' as const }
  }
  async deleteMessage(channel: string, messageId: string | readonly string[]) {
    const id = privateUid(channel)
    for (const mid of Array.isArray(messageId) ? messageId : [messageId]) await this.recall(id, mid)
  }
  commentMessage?: ReturnType<typeof commentChannel>['message']
  async getMessage(channel: string, rpid: string) {
    const message =
      this.commentMessage?.(channel, rpid) ||
      this.dm.get(channel.replace(/^private:/, '') + '/' + rpid)
    if (message) return message
    if (!videoChannel(channel)) {
      const found = (await this.getMessageList(channel, { limit: 100 })).find(
        (row) => row.id === rpid,
      )
      if (found) return found
      throw Error('最近一页私信中没有此消息')
    }
    return super.getMessage(channel, rpid)
  }
  async getChannel(channel: string) {
    if (videoChannel(channel)) return { id: channel, type: 'text' as const }
    return { id: channel, type: 'direct' as const, raw: { recipient: { id: privateUid(channel) } } }
  }
}

export async function apply(ctx: PluginContext, cfg) {
  if (!cfg.selfId) return
  const stop = new AbortController()
  ctx.on('dispose', () => stop.abort())
  await ctx.adapter(
    {
      name,
      platform: 'bilibili',
      events: ['message-created'],
      async connect(_, runtime) {
        const cookie = readSession(sessionFile(ctx.dataDir(), String(cfg.selfId)))
        if (!cookie) throw Error('未找到哔哩哔哩登录缓存，请重新扫码')
        const signal = runtime.signal ? AbortSignal.any([stop.signal, runtime.signal]) : stop.signal
        const deadline = () => AbortSignal.any([signal, AbortSignal.timeout(cfg.requestTimeout)])
        async function request(url: string, body?: URLSearchParams | FormData) {
          const res = await fetch(url, {
            method: body ? 'POST' : 'GET',
            body,
            signal: deadline(),
            redirect: 'error',
            headers: {
              Cookie: cookie,
              Referer: 'https://message.bilibili.com/',
              Origin: 'https://message.bilibili.com',
              'User-Agent': 'Mozilla/5.0',
            },
          })
          const retryAfter = Number(res.headers.get('retry-after')) || 0
          if (!res.ok) throw Object.assign(Error('哔哩哔哩 HTTP ' + res.status), { retryAfter })
          const result = parseResponse(await res.text())
          if (result.code !== 0)
            throw Object.assign(Error('哔哩哔哩 API 返回 ' + result.code), {
              apiCode: result.code,
              retryAfter,
            })
          return result.data
        }
        const nav = () => request(api + '/x/web-interface/nav')
        let info = await nav()
        if (!info.isLogin || String(info.mid) !== String(cfg.selfId))
          throw Error('扫码账号与登录 UID 不一致，请重新扫码')
        let keyTime = Date.now()
        const uid = String(info.mid)
        const device = randomUUID().toUpperCase()
        const csrf = /(?:^|;\s*)bili_jct=([^;]+)/.exec(cookie)?.[1]
        if (!csrf) throw Error('扫码凭据缺少 CSRF，请重新扫码')
        async function sign(values: Record<string, any>) {
          if (Date.now() - keyTime > 3600000) {
            info = await nav()
            keyTime = Date.now()
          }
          const keys = [info.wbi_img.img_url, info.wbi_img.sub_url]
            .map((url) => new URL(url).pathname.split('/').pop()!.split('.')[0])
            .join('')
          const params = new URLSearchParams({
            ...values,
            wts: String(Math.floor(Date.now() / 1000)),
          })
          params.sort()
          params.set(
            'w_rid',
            createHash('md5')
              .update(
                Array.from(
                  params,
                  ([k, v]) =>
                    encodeURIComponent(k) + '=' + encodeURIComponent(v.replace(/[!'()*]/g, '')),
                ).join('&') + mix.map((i) => keys[i]).join(''),
              )
              .digest('hex'),
          )
          return { wts: params.get('wts'), w_rid: params.get('w_rid') }
        }
        async function send(id: string, type: string, content: object | string) {
          const base = { w_sender_uid: uid, w_receiver_id: id, w_dev_id: device }
          const params = new URLSearchParams({ ...base, ...(await sign(base)) })
          const body = new URLSearchParams({
            build: '0',
            mobi_app: 'web',
            csrf: csrf!,
            csrf_token: csrf!,
          })
          for (const [k, v] of Object.entries({
            sender_uid: uid,
            receiver_id: id,
            receiver_type: '1',
            msg_type: type,
            msg_status: '0',
            content: typeof content === 'string' ? content : JSON.stringify(content),
            timestamp: params.get('wts')!,
            dev_id: device,
            new_face_version: '1',
          }))
            body.set('msg[' + k + ']', v)
          return (await request(im + '/web_im/v1/web_im/send_msg?' + params, body)).msg_key
        }
        const comments = commentChannel({
          file: ctx.dataDir('adapter', name, uid + '.comments.sqlite'),
          uid,
          csrf,
          request,
          runtime,
          signal,
          ignoreOffline: cfg.ignoreOfflineMessages,
          interval: (cfg.commentPollInterval || 30) * 1000,
        })
        const bot = new BilibiliBot(
          'bilibili',
          ctx.instanceId,
          uid,
          info.uname,
          ['text', 'image'],
          async (target, direct, elements, options) => {
            if (!direct && videoChannel(target))
              return comments.send(target, elements, options?.replyTo)
            const id = privateUid(target)
            let text = '',
              last: string | undefined
            async function flush() {
              if (text) {
                last = await send(id, '1', { content: text })
                text = ''
              }
            }
            for (const e of elements) {
              if (e.type !== 'image' && e.type !== 'img') {
                text += fallback(e)
                continue
              }
              await flush()
              const src = String(e.attrs.url || e.attrs.src || e.attrs.file || '')
              const blob = await mediaBlob(src, deadline())
              const form = new FormData()
              form.append('file_up', blob, 'image.' + (blob.type.split('/')[1] || 'png'))
              form.append('biz', 'im')
              form.append('csrf', csrf)
              const img = await request(api + '/x/dynamic/feed/draw/upload_bfs', form)
              last = await send(id, '2', {
                url: img.image_url,
                width: img.image_width,
                height: img.image_height,
                size: img.img_size ?? Math.ceil(blob.size / 1024),
                original: 1,
              })
            }
            await flush()
            return { id: last }
          },
        )
        bot.history = async (id, query) => {
          const limit = Math.min(100, Math.max(1, query.limit ?? 20))
          const params = new URLSearchParams({
            talker_id: id,
            session_type: '1',
            size: String(limit),
            mobi_app: 'web',
            build: '0',
          })
          if (query.next)
            params.set(query.direction === 'after' ? 'begin_seqno' : 'end_seqno', query.next)
          const page = await request(im + '/svr_sync/v1/svr_sync/fetch_session_msgs?' + params)
          const rows: Message[] = []
          for (const row of page.messages || []) {
            const sender = String(row.sender_uid),
              receiver = String(row.receiver_id)
            if (!((sender === id && receiver === uid) || (sender === uid && receiver === id)))
              continue
            const msg = directMessage(row, id)
            if (msg) rows.push(msg)
          }
          return rows.sort((a, b) =>
            query.order === 'asc' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt,
          )
        }
        bot.commentMessage = comments.message
        bot.recall = (id, mid) => send(id, '5', mid)
        let feeds: AbortController
        const control = {
          startPolling(interval = (cfg.commentPollInterval || 30) * 1000) {
            if ((feeds && !feeds.signal.aborted) || signal.aborted) return
            feeds = new AbortController()
            const active = AbortSignal.any([feeds.signal, signal])
            for (const feed of ['at', 'reply'] as const)
              void comments.poll(feed, active, Math.max(1000, interval))
          },
          stopPolling() {
            feeds?.abort()
          },
          isPollingActive() {
            return !!feeds && !feeds.signal.aborted && !signal.aborted
          },
          async sendComment(channel, content, target, mentions = []) {
            return (
              await comments.send(
                channel,
                [h.text(content)],
                String(target?.rpid || target?.parent || ''),
                mentions,
              )
            ).id
          },
        }
        bot.native = biliNative({
          uid,
          csrf,
          cookie,
          signal,
          deadline,
          sign,
          runtime,
          comments: control,
          dataDir: ctx.dataDir('adapter', name),
        })
        const started = Date.now()
        let since = cfg.ignoreOfflineMessages ? started * 1000 : 0
        const readThrough = new Map<string, bigint>()
        const seen = new Set<string>()
        const blocked = new Set(
          (cfg.nestedblocked?.blockedUids || []).map((row) => String(row.uid)),
        )
        async function poll() {
          let failures = 0
          while (!signal.aborted) {
            try {
              const sessions = await request(
                im +
                  '/session_svr/v1/session_svr/new_sessions?build=0&mobi_app=web&begin_ts=' +
                  since,
              )
              const rows = [...(sessions.session_list || [])]
              let pageOfSessions = sessions
              let boundary = Number.POSITIVE_INFINITY
              while (pageOfSessions.has_more && rows.length) {
                const oldest = Number(rows.at(-1).session_ts)
                if (!oldest || oldest <= since || oldest >= boundary) break
                boundary = oldest
                pageOfSessions = await request(
                  im +
                    '/session_svr/v1/session_svr/get_sessions?session_type=1&build=0&mobi_app=web&size=100&end_ts=' +
                    oldest,
                )
                const older = (pageOfSessions.session_list || []).filter(
                  (row) => row.session_ts > since && row.session_ts < oldest,
                )
                if (!older.length) break
                rows.push(...older)
              }
              let next = since
              for (const s of rows.reverse()) {
                next = Math.max(next, Number(s.session_ts) || 0)
                const partner = String(s.talker_id)
                if (s.session_type !== 1 || blocked.has('*') || blocked.has(partner)) continue
                const newest = BigInt(s.max_seqno || 0)
                const cursor = readThrough.get(partner) ?? 0n
                if (newest <= cursor) continue
                const pending = await unreadDirectMessages(
                  s,
                  cursor,
                  Math.floor(started / 1000),
                  cfg.ignoreOfflineMessages,
                  (before) => {
                    const params = new URLSearchParams({
                      talker_id: partner,
                      session_type: '1',
                      end_seqno: String(before),
                      size: '20',
                      build: '0',
                      mobi_app: 'web',
                    })
                    return request(im + '/svr_sync/v1/svr_sync/fetch_session_msgs?' + params)
                  },
                )
                signal.throwIfAborted()
                for (const m of pending) {
                  const key = String(m.msg_key),
                    time = m.timestamp * 1000
                  if (
                    seen.has(key) ||
                    String(m.sender_uid) !== String(s.talker_id) ||
                    String(m.receiver_id) !== uid ||
                    (m.msg_status === 1 && Number(m.msg_type) !== 5)
                  )
                    continue
                  seen.add(key)
                  if (seen.size > cfg.maxCacheSize) seen.delete(seen.values().next().value!)
                  if (Number(m.msg_type) === 5) {
                    const removed = String(m.content).replace(/^"|"$/g, '')
                    bot.dm.delete(partner + '/' + removed)
                    runtime.emitEvent?.('message-deleted', {
                      channel: { id: partner },
                      message: { id: removed },
                      raw: m,
                    })
                    continue
                  }
                  const message = directMessage(m, partner)
                  if (!message) continue
                  const { elements } = message
                  bot.dm.set(partner + '/' + key, message)
                  if (bot.dm.size > cfg.maxCacheSize) bot.dm.delete(bot.dm.keys().next().value!)
                  runtime.emitMessage({
                    type: 'private',
                    channelId: String(s.talker_id),
                    userId: String(m.sender_uid),
                    messageId: key,
                    timestamp: time,
                    elements,
                    raw: m,
                  })
                }
                readThrough.delete(partner)
                readThrough.set(partner, newest)
                if (readThrough.size > cfg.maxCacheSize)
                  readThrough.delete(readThrough.keys().next().value!)
              }
              since = next
              failures = 0
              if (bot.status !== 'online') {
                bot.status = 'online'
                runtime.statusChanged?.()
              }
            } catch {
              if (signal.aborted) return
              failures++
              bot.status = failures >= cfg.pollAutoShutdownThreshold ? 'error' : 'offline'
              runtime.statusChanged?.('哔哩哔哩私信轮询失败')
              if (bot.status === 'error') return
            }
            await delay(
              cfg.pollInterval * (failures >= cfg.pollFailureThreshold ? 4 : 1),
              undefined,
              {
                signal,
              },
            ).catch(() => {})
          }
        }
        control.startPolling()
        void poll()
        return bot
      },
      async disconnect(bot) {
        stop.abort()
        ;(bot as MessagingBot).status = 'offline'
      },
    },
    cfg,
  )
}
