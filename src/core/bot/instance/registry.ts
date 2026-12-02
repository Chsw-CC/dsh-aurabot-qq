// Bot 注册表：宿主与各插件视图共享同一列表。
// bots 同时支持三种取法：ctx.bots[0]、ctx.bots.get('id')、ctx.bots.list()。

import type { BotsAccessor, BotEvents, BotLike } from '../../../types/adapter/bot.ts'

import type { ConnectedBot } from '../../../types/adapter/protocol.ts'

export type { BotsAccessor } from '../../../types/adapter/bot.ts'

type Listener<K extends keyof BotEvents> = BotEvents[K]

export const botKey = (platform: string, id: string) => JSON.stringify([platform, id])

export function findBot<T extends BotLike>(bots: Iterable<T>, id: string, platform?: string): T | undefined {
  let match: T | undefined
  for (const bot of bots) {
    if (!bot || bot.id !== id || (platform !== undefined && bot.platform !== platform)) continue
    if (match) return undefined
    match = bot
  }
  return match
}

export class BotRegistry {
  readonly bots: ConnectedBot[] = []
  private readonly listeners: { [K in keyof BotEvents]: Set<Listener<K>> } = {
    online: new Set(),
    offline: new Set(),
    error: new Set(),
  }

  add(bot: ConnectedBot): void {
    const index = this.bots.findIndex(item => item?.platform === bot.platform && item.id === bot.id)
    if (index < 0) this.bots.push(bot)
    else this.bots[index] = bot
  }

  remove(target: BotLike | string): boolean {
    const bot = typeof target === 'string' ? this.get(target) : target
    const index = this.bots.indexOf(bot as ConnectedBot)
    if (index < 0) return false
    this.bots.splice(index, 1)
    return true
  }

  get(id: string, platform?: string): ConnectedBot | undefined {
    return findBot(this.bots, id, platform)
  }

  list(): ConnectedBot[] { return this.bots.slice() }

  on<K extends keyof BotEvents>(event: K, listener: Listener<K>): () => void {
    this.listeners[event].add(listener)
    return () => this.listeners[event].delete(listener)
  }

  emit<K extends keyof BotEvents>(event: K, ...args: Parameters<Listener<K>>): void {
    for (const listener of this.listeners[event]) {
      try {
        ;(listener as (...a: unknown[]) => void)(...args)
      } catch {
        // 一个监听器抛错不能影响其它监听器与宿主
      }
    }
  }
}

export function createBotsAccessor(registry: BotRegistry): BotsAccessor {
  return botCollection(registry.bots)
}

/** The array is live. Named login keys resolve against the same array as numeric indices. */
export function botCollection(source: BotLike[], wrap: (bot: BotLike) => BotLike = bot => bot): BotsAccessor {
  const originals = new WeakMap<BotLike, BotLike>()
  const project = (bot?: BotLike) => {
    if (!bot) return undefined
    const value = wrap(bot)
    originals.set(value, bot)
    return value
  }
  const view = new Proxy(source, {
    get(items, prop, receiver) {
      if (prop === 'get') return (id: string, platform?: string) => project(findBot(items, id, platform))
      if (prop === 'list') return () => Array.from(view)
      if (typeof prop === 'string' && /^\d+$/.test(prop)) return project(items[Number(prop)])
      if (typeof prop === 'string' && prop.includes(':')) return project(items.find(bot => bot && `${bot.platform}:${bot.selfId}` === prop))
      return Reflect.get(items, prop, receiver)
    },
    set(items, prop, value) {
      return Reflect.set(items, prop, originals.get(value) ?? value)
    },
    deleteProperty(items, prop) {
      if (typeof prop === 'string' && prop.includes(':')) {
        const index = items.findIndex(bot => bot && `${bot.platform}:${bot.selfId}` === prop)
        if (index < 0) return false
        items.splice(index, 1)
        return true
      }
      return Reflect.deleteProperty(items, prop)
    },
  }) as BotsAccessor
  return view
}
