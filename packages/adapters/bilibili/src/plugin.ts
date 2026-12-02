import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { Schema } from '../../../../src/core/config/shape/schema.ts'
import { h } from '../../../../src/core/message/element/element.ts'
import { MessagingBot, fallback, mediaBlob } from '../../messaging.ts'
import type { PluginContext } from '../../../../src/types/plugin/ctx.ts'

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
  commentPollInterval: Schema.number().min(10).max(300).default(30).description('视频评论通知轮询间隔（秒）'),
  requestTimeout: Schema.number().min(3000).max(30000).default(10000),
  maxCacheSize: Schema.natural().min(100).max(10000).default(1000),
  ignoreOfflineMessages: Schema.boolean().default(true),
  nestedblocked: Schema.object({
    blockedUids: Schema.array(Schema.object({ name: Schema.string(), uid: Schema.string() })).default([]),
  }).description('私信屏蔽名单'),
  pollFailureThreshold: Schema.natural().min(1).default(10),
  pollAutoShutdownThreshold: Schema.natural().min(1).default(30),
})

const api = 'https://api.bilibili.com'
const im = 'https://api.vc.bilibili.com'
const mix = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12,
  38, 41, 13,
]

function privateUid(target: string) {
  const id = target.replace(/^private:/, '')
  if (!/^\d+$/.test(id)) throw Error('哔哩哔哩私信需要用户 UID')
  return id
}

class BilibiliBot extends MessagingBot {
  commentMessage?: ReturnType<typeof commentChannel>['message']
  async getMessage(channel: string, rpid: string) {
    const message = this.commentMessage?.(channel, rpid)
    return message ?? super.getMessage(channel, rpid)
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
          if (result.code !== 0) throw Object.assign(Error('哔哩哔哩 API 返回 ' + result.code), { apiCode: result.code, retryAfter })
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
        async function send(id: string, type: string, content: object) {
          if (Date.now() - keyTime > 3600000) {
            info = await nav()
            keyTime = Date.now()
          }
          const keys = [info.wbi_img.img_url, info.wbi_img.sub_url]
            .map((url) => new URL(url).pathname.split('/').pop()!.split('.')[0])
            .join('')
          const params = new URLSearchParams({
            w_sender_uid: uid,
            w_receiver_id: id,
            w_dev_id: device,
            wts: String(Math.floor(Date.now() / 1000)),
          })
          params.sort()
          params.set(
            'w_rid',
            createHash('md5')
              .update(params.toString() + mix.map((i) => keys[i]).join(''))
              .digest('hex'),
          )
          const body = new URLSearchParams({ build: '0', mobi_app: 'web', csrf: csrf!, csrf_token: csrf! })
          for (const [k, v] of Object.entries({
            sender_uid: uid,
            receiver_id: id,
            receiver_type: '1',
            msg_type: type,
            msg_status: '0',
            content: JSON.stringify(content),
            timestamp: params.get('wts')!,
            dev_id: device,
            new_face_version: '1',
          }))
            body.set('msg[' + k + ']', v)
          return (await request(im + '/web_im/v1/web_im/send_msg?' + params, body)).msg_key
        }
        const comments = commentChannel({
          file: ctx.dataDir('adapter', name, uid + '.comments.sqlite'), uid, csrf, request, runtime, signal,
          ignoreOffline: cfg.ignoreOfflineMessages, interval: (cfg.commentPollInterval || 30) * 1000,
        })
        const bot = new BilibiliBot(
          'bilibili',
          ctx.instanceId,
          uid,
          info.uname,
          ['text', 'image', 'channel:reply-required'],
          async (target, direct, elements, options) => {
            if (!direct && videoChannel(target)) return comments.send(target, elements, options?.replyTo)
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
        bot.commentMessage = comments.message
        const started = Date.now()
        let since = cfg.ignoreOfflineMessages ? started * 1000 : 0
        const readThrough = new Map<string, number>()
        const seen = new Set<string>()
        const blocked = new Set((cfg.nestedblocked?.blockedUids || []).map((row) => String(row.uid)))
        async function poll() {
          let failures = 0
          while (!signal.aborted) {
            try {
              const sessions = await request(
                im + '/session_svr/v1/session_svr/new_sessions?build=0&mobi_app=web&begin_ts=' + since,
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
                if (
                  s.session_type !== 1 ||
                  !s.unread_count ||
                  blocked.has('*') ||
                  blocked.has(String(s.talker_id))
                )
                  continue
                const partner = String(s.talker_id)
                let cursor = Math.max(readThrough.get(partner) || 0, Number(s.ack_seqno) || 0)
                while (cursor < s.max_seqno) {
                  const end = Math.min(cursor + 20, Number(s.max_seqno))
                  const params = new URLSearchParams({
                    talker_id: String(s.talker_id),
                    session_type: '1',
                    begin_seqno: String(cursor),
                    end_seqno: String(end + 1),
                    size: '20',
                    build: '0',
                    mobi_app: 'web',
                  })
                  const page = await request(im + '/svr_sync/v1/svr_sync/fetch_session_msgs?' + params)
                  for (const m of (page.messages || []).sort((a, b) => a.msg_seqno - b.msg_seqno)) {
                    const key = String(m.msg_key),
                      time = m.timestamp * 1000
                    if (
                      seen.has(key) ||
                      String(m.sender_uid) !== String(s.talker_id) ||
                      String(m.receiver_id) !== uid ||
                      m.msg_status === 1 ||
                      (cfg.ignoreOfflineMessages && time < Math.floor(started / 1000) * 1000)
                    )
                      continue
                    let content
                    try {
                      content = JSON.parse(m.content)
                    } catch {
                      continue
                    }
                    if (m.msg_type !== 1 && m.msg_type !== 2) continue
                    runtime.emitMessage({
                      type: 'private',
                      channelId: String(s.talker_id),
                      userId: String(m.sender_uid),
                      messageId: key,
                      timestamp: time,
                      elements:
                        m.msg_type === 2 ? [h.image(content.url)] : [h.text(String(content.content ?? ''))],
                    })
                    seen.add(key)
                    if (seen.size > cfg.maxCacheSize) seen.delete(seen.values().next().value!)
                  }
                  cursor = end
                  readThrough.delete(partner)
                  readThrough.set(partner, cursor)
                  if (readThrough.size > cfg.maxCacheSize) readThrough.delete(readThrough.keys().next().value!)
                }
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
            await delay(cfg.pollInterval * (failures >= cfg.pollFailureThreshold ? 4 : 1), undefined, {
              signal,
            }).catch(() => {})
          }
        }
        void comments.poll('at')
        void comments.poll('reply')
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
