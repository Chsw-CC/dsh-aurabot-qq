import { rmSync } from 'node:fs'
import { createFeedMonitor } from './feed.ts'
import { openAccount } from './client.ts'
import { accountFile, listAccounts, readSession } from './session.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import type { BilibiliService } from '../../sdk/types/bilibili.js'

export type BilibiliProvider = Omit<ReturnType<typeof createBilibiliService>, 'forget'>

export function createBilibiliService(
  ctx: Pick<
    PluginContext,
    'signal' | 'emit' | 'parallel' | 'setTimeout' | 'root' | 'dataDir' | 'logger' | 'profileId'
  >,
  directory?: string,
  requestHttp?: (url: string | URL, init?: RequestInit) => Promise<Response>,
) {
  function credentials(uid: string) {
    const cookie = readSession(accountFile(uid, directory))
    if (!cookie) throw Error('未找到哔哩哔哩登录缓存，请重新扫码')
    return cookie
  }
  const accountStops = new Map<string, AbortController>()
  function accountSignal(uid: string) {
    let stop = accountStops.get(uid)
    if (!stop) {
      stop = new AbortController()
      accountStops.set(uid, stop)
    }
    return stop.signal
  }
  function connect(uid: string, signal: AbortSignal, timeout = 10000) {
    const cookie = credentials(uid)
    return openAccount(
      uid,
      cookie,
      AbortSignal.any([ctx.signal, accountSignal(uid), signal]),
      timeout,
      requestHttp,
    )
  }
  async function open(uid: string, cookie: string, signal: AbortSignal) {
    const api = await openAccount(uid, cookie, signal, 10000, requestHttp)
    signal.throwIfAborted()
    let native: ReturnType<typeof api.native>
    function call(action: string, params: Record<string, unknown>) {
      signal.throwIfAborted()
      native ??= api.native({
        dataDir: ctx.dataDir('api'),
        runtime: {
          emitEvent: (event, data) => ctx.emit(event, data),
          log: (message: string) => ctx.logger.debug(message),
        },
        comments: {
          stopPolling() {},
        },
      })
      return native(action, params)
    }
    return { api, call }
  }
  const sessions = new Map<
    string,
    {
      uid: string
      cookie: string
      stop: AbortController
      pending: ReturnType<typeof open>
    }
  >()
  function client(uid: string) {
    ctx.signal.throwIfAborted()
    const cookie = credentials(uid)
    const key = JSON.stringify([uid, ctx.profileId])
    const previous = sessions.get(key)
    if (previous?.cookie === cookie) return previous.pending
    previous?.stop.abort()
    const stop = new AbortController()
    const pending = open(
      uid,
      cookie,
      AbortSignal.any([ctx.signal, accountSignal(uid), stop.signal]),
    ).catch((error) => {
      if (sessions.get(key)?.stop === stop) sessions.delete(key)
      stop.abort()
      throw error
    })
    sessions.set(key, { uid, cookie, stop, pending })
    return pending
  }

  const monitor = createFeedMonitor(ctx, async (uid, baseline, offset) => {
    const { api } = await client(uid)
    return api.feed(baseline, offset)
  })
  const service: BilibiliService = {
    accounts: () => listAccounts(directory),
    account(uid) {
      return {
        dynamics: {
          watch: () => monitor.watch(uid),
          async remove(dynamicId) {
            return (await client(uid)).api.dynamics.remove(dynamicId)
          },
          async publish(input) {
            return (await client(uid)).api.dynamics.publish(input)
          },
        },
        videos: {
          async submit(input) {
            return (await client(uid)).api.videos.submit(input)
          },
        },
        messages: {
          async sendText(to, text) {
            return (await client(uid)).api.messages.sendText(to, text)
          },
          async sendImage(to, blob) {
            return (await client(uid)).api.messages.sendImage(to, blob)
          },
          async recall(to, messageId) {
            return (await client(uid)).api.messages.recall(to, messageId)
          },
        },
        comments: {
          async create(input) {
            return (await client(uid)).api.comments.create(input)
          },
          async reply(input) {
            return (await client(uid)).api.comments.reply(input)
          },
        },
        async internal(action, params = {}) {
          if (
            [
              'startCommentPolling',
              'stopCommentPolling',
              'isCommentPollingActive',
              'sendComment',
            ].includes(action)
          )
            throw Error(
              '聊天评论路由由适配器管理，主动发评论请使用 comments.create 或 comments.reply',
            )
          return (await client(uid)).call(action, params)
        },
      }
    },
  }
  function forget(uid: string) {
    rmSync(accountFile(uid, directory), { force: true })
    accountStops.get(uid)?.abort()
    accountStops.delete(uid)
    for (const [key, session] of sessions) if (session.uid === uid) sessions.delete(key)
    monitor.reset(uid)
  }
  return { ...service, connect, forget }
}
