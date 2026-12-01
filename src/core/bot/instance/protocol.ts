import { setTimeout as delay } from 'node:timers/promises'
import { isBaseBotMethod, UnsupportedApiError } from '../index.ts'
import { sentIds } from '../send-events.ts'
import type { AdapterBot, ConnectedBot, Login, NativeApi, NativeMethod, Page } from '../../../types/adapter/protocol.ts'
import type { BotStatus } from '../../../types/adapter/bot.ts'

const statusCode: Record<BotStatus, Login['status']> = { registered: 0, offline: 0, error: 0, connecting: 2, online: 1 }
export function loginSnapshot(bot: Pick<AdapterBot, 'selfId' | 'platform' | 'status'>, profile?: { nickname?: string; avatar?: string }): Login {
  return {
    platform: bot.platform, status: statusCode[bot.status], user: {
      id: bot.selfId,
      ...(profile?.nickname && { name: profile.nickname }), ...(profile?.avatar && { avatar: profile.avatar })
    }
  }
}

const voidWrites = new Set(['editMessage', 'deleteMessage', 'handleFriendRequest', 'handleGuildMemberRequest', 'handleGuildRequest',
  'kickGuildMember', 'muteGuildMember', 'setGuildMemberRole', 'unsetGuildMemberRole', 'updateGuildRole', 'deleteGuildRole',
  'updateChannel', 'deleteChannel', 'createReaction', 'deleteReaction', 'clearReaction'])
const resultWrites = new Set(['createDirectChannel', 'createChannel', 'createGuildRole'])
const queries = new Set(['getUser', 'getFriendList', 'getGuild', 'getGuildList', 'getUserList', 'getChannel', 'getChannelList',
  'getMessage', 'getGuildMember', 'getGuildRoleList', 'getReactionList'])
const iterators = new Map(Object.entries({
  getFriendIter: 'getFriendPage', getGuildIter: 'getGuildPage',
  getChannelIter: 'getChannelPage', getGuildMemberIter: 'getGuildMemberList', getGuildRoleIter: 'getGuildRoleList',
  getReactionIter: 'getReactionList', getMessageIter: 'getMessagePage'
}))
const arrays = new Map(Object.entries({
  getFriendPage: 'getFriendList', getGuildPage: 'getGuildList',
  getChannelPage: 'getChannelList', getGuildMemberList: 'getUserList'
}))

async function* iterate(fetch: (cursor?: string) => Promise<Page<unknown>>) {
  const visited = new Set<string>()
  let cursor: string | undefined
  do {
    const page = await fetch(cursor)
    yield* page.data
    cursor = page.next
    if (cursor && visited.has(cursor)) throw Error('适配器返回了重复的分页游标')
    if (cursor) visited.add(cursor)
  } while (cursor)
}

function nativeApi(bot: AdapterBot, missing: (method: string) => void): NativeApi {
  const source = bot.internal
  const invoke = async (action: string, params?: Record<string, unknown>, options?: { timeoutMs?: number }) => {
    if (typeof source === 'function' && !isBaseBotMethod(source)) return source.call(bot, action, params, options)
    if (source && typeof source === 'object' && !(action in Object.prototype)) {
      const method = source[action]
      if (typeof method === 'function') return method.call(source, params, options)
    }
    missing('internal.' + action)
    throw new UnsupportedApiError(bot, 'internal.' + action)
  }
  return new Proxy(invoke, {
    get(target, key, receiver) {
      if (key === 'then') return undefined
      if (typeof key !== 'string' || key in target) return Reflect.get(target, key, receiver)
      return ((params, options) => invoke(key, params, options)) as NativeMethod
    },
  }) as NativeApi
}

export async function broadcastMessages(bot: Pick<ConnectedBot, 'sendMessage'>, channels: readonly string[], content: unknown, interval = 0) {
  const ids: string[] = []
  for (const [index, channel] of channels.entries()) {
    if (index && interval > 0) await delay(interval)
    ids.push(...sentIds(await bot.sendMessage(channel, content)))
  }
  return ids
}

export function protocolMethods(bot: AdapterBot, current: () => ConnectedBot, allowed: () => boolean, report: (message: string) => void,
  prepare: (content: unknown) => Promise<unknown>) {
  const raw = (name: string): Function | undefined => {
    const method = Reflect.get(bot, name)
    return typeof method === 'function' && !isBaseBotMethod(method) ? method : undefined
  }
  const missing = (name: string) => report('机器人实例 ' + bot.platform + '/' + current().id + ' 未实现 ' + name)
  function supports(name: string): boolean {
    if (['getLogin', 'getSelf', 'getSelfId', 'broadcast', 'supportsApi'].includes(name)) return true
    const page = iterators.get(name)
    if (page) return supports(page)
    if (name === 'supportsEvent') return true
    if (name === 'internal') return !!bot.internal && !isBaseBotMethod(bot.internal)
    if (!api.has(name) && !['sendMessage', 'sendPrivateMessage', 'sendTyping', 'getFileUrl', 'updateMessage'].includes(name)) return false
    if (raw(name)) return bot.supportsApi?.(name) ?? true
    if (name === 'editMessage') return !!raw('updateMessage') && (bot.supportsApi?.('updateMessage') ?? true)
    if (name === 'getMessagePage') return !!raw('getMessageList') && (bot.supportsApi?.('getMessageList') ?? true)
    if (name === 'getMessageList') return !!raw('getMessagePage') && (bot.supportsApi?.('getMessagePage') ?? true)
    const list = arrays.get(name)
    return !!list && supports(list)
  }
  const api = new Map<string, Function>()
  for (const name of [...voidWrites, ...resultWrites, ...queries, ...arrays.keys(), 'getMessagePage', 'getMessageList']) {
    const invoke = async (...args: any[]) => {
      if (!supports(name)) {
        missing(name)
        if (voidWrites.has(name)) return
        throw new UnsupportedApiError(bot, name)
      }
      if ((voidWrites.has(name) || resultWrites.has(name)) && !allowed()) throw Error('机器人已断开')
      if (name === 'deleteMessage') {
        for (const id of Array.isArray(args[1]) ? args[1] : [args[1]]) {
          if (!allowed()) throw Error('机器人已断开')
          await bot.deleteMessage!(args[0], id)
        }
        return
      }
      if (name === 'editMessage') {
        const content = await prepare(args[2])
        if (!allowed()) throw Error('机器人已断开')
        await (raw(name) ?? raw('updateMessage'))!.call(bot, args[0], args[1], content)
        return
      }
      const method = raw(name)
      if (method) return method.apply(bot, args)
      if (name === 'getMessagePage') return { data: await bot.getMessageList!(args[0], args[1]) }
      if (name === 'getMessageList') return (await bot.getMessagePage!(args[0], args[1])).data
      const list = arrays.get(name)!
      const arity = name === 'getChannelPage' || name === 'getGuildMemberList' ? 1 : 0
      return { data: args[arity] ? [] : await raw(list)!.apply(bot, args.slice(0, arity)) }
    }
    api.set(name, async (...args: unknown[]) => {
      try { return await invoke(...args) }
      catch (error) {
        if (!voidWrites.has(name) || (error as { code?: string } | null)?.code !== 'UNSUPPORTED_API') throw error
        missing(name)
      }
    })
  }
  for (const [name, page] of iterators) {
    api.set(name, (...args: any[]) => iterate(async cursor => {
      if (name !== 'getMessageIter') return api.get(page)!(...args, cursor)
      const result = await current().getMessagePage(args[0], { next: cursor, direction: 'before' })
      return { data: result.data, next: result.prev ?? result.next }
    }))
  }
  api.set('broadcast', (channels: readonly string[], content: unknown, interval?: number) => broadcastMessages(current(), channels, content, interval))
  api.set('supportsApi', supports)
  api.set('getLogin', async () => {
    if (raw('getLogin')) return bot.getLogin!()
    const login = loginSnapshot(bot)
    if (bot.status === 'online') login.user = await current().getSelf()
    return login
  })
  if (!bot.sendTyping) api.set('sendTyping', async () => { })
  if (!bot.getFileUrl) api.set('getFileUrl', async (_id, file) => file.url ?? '')
  if (!bot.updateMessage) api.set('updateMessage', async () => { throw new UnsupportedApiError(bot, 'updateMessage') })
  api.set('getSelf', () => bot.getSelf?.() ?? Promise.resolve({ id: bot.selfId }))
  api.set('getSelfId', () => bot.selfId)
  api.set('internal', nativeApi(bot, missing))
  return api
}
