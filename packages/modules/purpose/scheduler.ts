import { ownerId } from '../../../src/core/config/owners.ts'
import { targetKey, type Target } from '../../../src/core/pipeline/target.ts'
import type { BotLike } from '../../../src/types/adapter/bot.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { boundPersona } from '../../../src/persona/bindings.ts'
import { personaScope } from '../../../src/persona/personas.ts'
import { createPurpose } from './impl/module/index.ts'
import { mainBot, openOwnerChannel, ownerTargets } from './owners.ts'

type Engine = ReturnType<typeof createPurpose>
type Dependencies = Parameters<typeof createPurpose>[0]

export function createPurposeScheduler(ctx: PluginContext, deps: Dependencies) {
  let login: { bot: BotLike; self: string } | undefined
  const primaryIdentity = () => {
    const bot = mainBot(ctx)
    if (!active || bot?.status !== 'online') return undefined
    if (login?.bot !== bot || login.self !== bot.selfId) login = { bot, self: bot.selfId }
    return login
  }
  const primary = createPurpose({ ...deps, primaryIdentity })
  const engines = new Map<string, { engine: Engine; self: string; engineBot: BotLike }>()
  let active = true, working = false, cursor = 0
  ctx.effect(() => { active = false; engines.clear() })

  function entries() {
    const owners = ownerTargets(ctx)
    const keys = new Set(owners.map(targetKey))
    for (const key of engines.keys()) if (!keys.has(key)) engines.delete(key)
    return owners.map(target => {
      const bot = ctx.bots.get(target.botId, target.platform)
      const key = targetKey(target)
      let entry = engines.get(key)
      if (!entry || entry.self !== bot.selfId || entry.engineBot !== bot) {
        const channel = openOwnerChannel(ctx, target, bot, () => active && engines.get(key) === entry)
        entry = { self: bot.selfId, engineBot: bot, engine: createPurpose({ ...deps, channel }) }
        engines.set(key, entry)
      }
      return { target, engine: entry.engine }
    })
  }

  function select(target?: Target) {
    const all = entries()
    if (target) return all.find(row => targetKey(row.target) === targetKey(target))?.engine
    return all.length === 1 ? all[0].engine : undefined
  }

  async function tick() {
    if (!active || working || !ctx.root.config.enabled || ctx.root.config.debug) return
    working = true
    try {
      const all = entries().filter(({ target }) =>
        ctx.root.config.owners.some(owner => owner.platform === target.platform && owner.botId === target.botId && owner.userId === target.id) ||
        (ctx.chat.connections().filter(row => row.platform === target.platform).length <= 1 && ctx.bots.list().filter(bot => bot.platform === target.platform).length === 1))
      for (let n = 0; n < all.length && active; n++) {
        const i = (cursor + n) % all.length
        if (await personaScope.run(boundPersona(ctx.root.config, all[i].target), () => all[i].engine.tick())) { cursor = i + 1; return true }
      }
    } finally { working = false }
  }

  async function fire(reason = '手动', target?: Target) {
    if (!active || !ctx.root.config.enabled || ctx.root.config.debug) return { outcome: 'disabled' }
    if (working) return { outcome: 'skipped-busy' }
    const all = entries()
    const row = target ? all.find(entry => targetKey(entry.target) === targetKey(target)) : all.length === 1 ? all[0] : undefined
    if (!row) return { outcome: all.length ? 'select-owner' : 'no-owner' }
    working = true
    try { return await personaScope.run(boundPersona(ctx.root.config, row.target), () => row.engine.fire(reason)) } finally { working = false }
  }
  return {
    ...primary, select, tick, fire, run: fire,
    status: (target?: Target) => select(target)?.status(),
    state: (target?: Target) => select(target)?.state(),
    preview: (target?: Target) => select(target)?.preview(),
    targets: () => entries().map(row => row.target),
    closeReminder(id: string) {
      for (const { engine } of entries()) if (engine.reminders().some(row => row.id === id)) return engine.closeReminder(id)
      return primary.closeReminder(id)
    },
  }
}
