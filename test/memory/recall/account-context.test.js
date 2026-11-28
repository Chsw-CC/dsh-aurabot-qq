import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalize } from '../../../src/core/config/index.ts'
import { createMemoryStore } from '../../../packages/modules/memory/engine/index.ts'
import { roomKey } from '../../../src/core/bot/room.ts'
import { createContextBuilder } from '../../../packages/modules/memory/engine/context.ts'
import { followUpChatAllowed } from '../../../packages/modules/memory/engine/query/query.ts'

test('同号用户与多机器人分别校验主人，见闻只来自同一机器人', () => {
  const cfg = { owners: [{ platform: 'matrix', botId: 'home', userId: 'alice' }, { platform: 'telegram', botId: 'work', userId: 'bob' }],
    group: { ownerBrief: { enabled: true } }, memory: { crossContext: true } }
  const chat = (platform, botId, userId) => ({ kind: 'private', userId, chatId: roomKey({ type: 'private', platform, botId, id: userId }) })
  const logs = [
    ['matrix', 'home', 'group', '本账号群聊记录'], ['matrix', 'home', 'channel', '同号频道独立记录'],
    ['matrix', 'work', 'group', '其他账号的记录'], ['telegram', 'work', 'group', '第二位主人的记录'],
  ].map(([platform, botId, type, text]) => ({ t: Date.now(), who: 'bot', text, chatId: roomKey({ platform, botId, type, id: '42' }) }))
  const builder = createContextBuilder({ getConfig: () => cfg, cache: {}, log: { info() {} }, rememberedRow: () => true,
    dayKey: date => date ? 'yesterday' : 'today', hub: { chatLogOf: day => day === 'today' ? logs : [] } })
  const read = target => [builder.crossHint(target), builder.groupBackdrop(target, '群里在聊什么')]
  const first = chat('matrix', 'home', 'alice')
  const second = chat('telegram', 'work', 'bob')
  for (const hint of read(first)) {
    assert.match(hint, /本账号群聊记录/)
    assert.match(hint, /同号频道独立记录/)
    assert.doesNotMatch(hint, /其他账号|第二位主人/)
  }
  for (const hint of read(second)) {
    assert.match(hint, /第二位主人的记录/)
    assert.doesNotMatch(hint, /本账号|其他账号|同号频道/)
  }
  assert.ok(followUpChatAllowed(second.chatId, cfg))
  for (const stranger of [chat('matrix', 'work', 'alice'), chat('telegram', 'work', 'alice')]) {
    assert.deepEqual(read(stranger), ['', ''])
    assert.equal(followUpChatAllowed(stranger.chatId, cfg), false)
  }
})

test('同一用户 ID 在三个机器人上的相处经验与说话习惯独立保存、读取和编辑', t => {
  const directory = mkdtempSync(join(tmpdir(), 'aurabot-private-reflection-'))
  const cfg = normalize({ memory: { enabled: true, profileOnlyAcquainted: false } })
  const store = createMemoryStore({ getConfig: () => cfg, dsh: null, directory, hub: null, log: { info() {}, warn() {}, debug() {} } })
  t.after(() => { store.close(); rmSync(directory, { recursive: true, force: true }) })
  const accounts = [['matrix', 'home'], ['matrix', 'work'], ['telegram', 'home']]
  const rooms = accounts.map(([platform, botId]) => roomKey({ platform, botId, type: 'private', id: '42' }))
  for (const [i, key] of rooms.entries()) {
    assert.equal(store.setInsights(key, ['约定' + i]), true)
    assert.equal(store.setStyle(key, ['习惯' + i]), true)
  }
  for (const [i, chatId] of rooms.entries()) {
    const context = store.contextFor({ kind: 'private', userId: '42', chatId }, '')
    assert.ok(context.includes('约定' + i) && context.includes('习惯' + i))
    assert.ok(!context.includes('约定' + ((i + 1) % 3)) && !context.includes('习惯' + ((i + 1) % 3)))
  }
  assert.equal(store.setInsights('42', ['无会话']), false)
  assert.equal(store.setStyle('self', ['自己的习惯']), true)
  assert.deepEqual(store.personaPerson('42').reflections.map(r => [r.key, r.list[0].text, r.styles[0]]).sort(),
    rooms.map((key, i) => [key, '约定' + i, '习惯' + i]).sort())
})
