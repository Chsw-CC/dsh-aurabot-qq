import { roomKey, roomOf } from '../../../src/core/bot/room.ts'
import { boundPersona } from '../../../src/persona/bindings.ts'
import { personaDataDir, personaDataRoots } from '../../../src/persona/personas.ts'

export function syncOwnerFacts(ctx, storeOf) {
  const cfg = ctx.root.config
  if (!cfg.memory?.enabled || cfg.debug) return
  const byDirectory = new Map(personaDataRoots(cfg).map(row => [row.dir, { id: row.id, facts: new Map() }]))
  const knownBots = new Map<string, Set<string>>()
  function rememberBot(platform: string, id: string) {
    if (!knownBots.has(platform)) knownBots.set(platform, new Set())
    knownBots.get(platform).add(id)
  }
  for (const bot of ctx.bots?.list() || []) rememberBot(bot.platform, bot.id)
  const previous = new Map()
  for (const [dir, group] of byDirectory) {
    const rows = storeOf(group.id).ownerFacts()
    previous.set(dir, rows)
    for (const row of rows) {
      const room = roomOf(row.chatId)
      if (room) rememberBot(room.platform, room.botId)
    }
  }
  for (const owner of cfg.owners || []) {
    const accounts = owner.botId ? [owner.botId] : (knownBots.get(owner.platform) || [])
    for (const botId of accounts) {
      const target = { platform: owner.platform, botId, type: 'private' as const, id: owner.userId }
      const pid = boundPersona(cfg, target)
      const directory = personaDataDir(cfg, pid)
      const group = byDirectory.get(directory) || { id: pid, facts: new Map() }
      group.facts.set(roomKey(target), { about: owner.userId, text: (owner.note ? owner.note + '（' + owner.userId + '）' : owner.userId) + ' 是此机器人的主人。' })
      byDirectory.set(directory, group)
    }
  }
  for (const [dir, { id, facts }] of byDirectory) {
    const store = storeOf(id)
    for (const row of previous.get(dir) || []) {
      if (facts.get(row.chatId)?.text === row.text) facts.delete(row.chatId)
      else store.remove(row.id)
    }
    for (const [chatId, fact] of facts) store.add({ ...fact, chatId, source: 'owner-binding', tags: ['主人'], importance: 1, tier: 'core' })
  }
}
