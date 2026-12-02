import { setTimeout as delay } from 'node:timers/promises'
import { Schema } from '../../../../src/core/config/shape/schema.ts'
import type { AdapterRuntime } from '../../../../src/types/adapter/adapter.ts'
import type { PluginContext } from '../../../../src/types/plugin/ctx.ts'
import { telegramApi, TelegramError, type Api } from './api.ts'
import { TelegramBot } from './bot.ts'
import { displayName, inbound, type Person, type Update } from './message.ts'

export const name = 'adapter-telegram'
export const usage = '填写从 **BotFather** 获取的 Bot Token。使用自建 Bot API 服务时，再修改接口地址。'
export const kind = 'adapter'
export const reusable = true
export const reloadOnConfig = true
export const config = Schema.object({
  token: Schema.string().role('secret').required().description('从 BotFather 获取的 Bot Token'),
  endpoint: Schema.string().default('https://api.telegram.org').description('Telegram Bot API 地址'),
})
interface Settings { token: string; endpoint: string }

function dispatch(update: Update, bot: TelegramBot, runtime: AdapterRuntime) {
  const message = update.message ?? update.edited_message
  if (!message) return
  const channel = { id: String(message.chat.id), type: message.chat.type === 'private' ? 1 : 0 }
  const guild = channel.type === 0 ? { id: channel.id, name: message.chat.title } : undefined
  const notice = { sn: update.update_id, timestamp: message.date * 1000, guild, channel }
  if (update.edited_message) {
    runtime.emitEvent?.('message-updated', { ...notice, user: message.from && { id: String(message.from.id) },
      message: { id: String(message.message_id), content: message.text ?? message.caption ?? '' } })
    return
  }
  function member(event: 'added' | 'removed', person: Person) {
    if (!guild) return
    const user = { id: String(person.id), name: displayName(person) }
    runtime.emitEvent?.((user.id === bot.selfId ? 'guild-' : 'guild-member-') + event, { ...notice, user, member: { user } })
  }
  for (const person of message.new_chat_members ?? []) member('added', person)
  if (message.left_chat_member) member('removed', message.left_chat_member)
  const incoming = inbound(message, update.update_id, bot.self)
  if (incoming) runtime.emitMessage(incoming)
}

async function poll(api: Api, bot: TelegramBot, runtime: AdapterRuntime, signal: AbortSignal) {
  let offset: number | undefined
  let backoff = 1000
  const status = (next: TelegramBot['status'], reason?: string) => {
    if (bot.status === next) return
    bot.status = next
    runtime.statusChanged?.(reason)
  }
  while (!signal.aborted) {
    try {
      const updates = await api<Update[]>('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'edited_message'] }, 35_000)
      if (signal.aborted) return
      status('online')
      backoff = 1000
      for (const update of updates) {
        if (offset !== undefined && update.update_id < offset) continue
        dispatch(update, bot, runtime)
        offset = update.update_id + 1
      }
    } catch (error) {
      if (signal.aborted) return
      const reason = error instanceof TelegramError ? error.message : '无法连接 Telegram Bot API'
      if (error instanceof TelegramError && [401, 403, 409].includes(error.code)) {
        status('error', reason)
        return
      }
      status('offline', reason)
      const retry = error instanceof TelegramError && error.retryAfter ? error.retryAfter * 1000 : backoff
      await delay(retry, undefined, { signal }).catch(() => {})
      backoff = Math.min(backoff * 2, 30_000)
    }
  }
}

export async function apply(ctx: PluginContext, settings: Settings) {
  if (!settings.token) return
  const controller = new AbortController()
  ctx.on('dispose', () => controller.abort())
  let receive: (() => Promise<void>) | undefined
  await ctx.adapter({
    name, platform: 'telegram',
    events: ['message-created', 'message-updated', 'guild-added', 'guild-removed', 'guild-member-added', 'guild-member-removed'],
    async connect(_, runtime) {
      const signal = runtime.signal ? AbortSignal.any([runtime.signal, controller.signal]) : controller.signal
      const api = telegramApi(settings.token, settings.endpoint, signal)
      const self = await api<Person>('getMe')
      const bot = new TelegramBot(ctx.instanceId, self, api)
      receive = () => poll(api, bot, runtime, signal)
      return bot
    },
    async disconnect(bot) { controller.abort(); (bot as TelegramBot).status = 'offline' },
  }, settings)
  void receive?.().catch(error => { if (!controller.signal.aborted) ctx.logger.warn('Telegram 接收中止', String(error)) })
}
