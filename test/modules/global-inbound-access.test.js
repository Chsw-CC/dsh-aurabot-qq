import { tempV2Dir } from '../helpers/v2-data.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { cleanupDir } from '../helpers/cleanup.js'
import {
  acceptsInbound,
  defaultInboundAccess,
} from '../../src/chat/inbound/filter/global-access.ts'

test('白名单区分平台、机器人和会话类型，黑名单优先', () => {
  const policy = {
    ...defaultInboundAccess,
    blacklistEnabled: true,
    limitGroups: true,
    limitPrivate: true,
    groups: [{ platform: 'alpha', botId: 'second', id: 'g' }],
    privateUsers: [{ platform: 'alpha', id: 'u' }],
    blockedUsers: [{ platform: '*', id: 'blocked' }],
  }
  const pass = (platform, id, type, userId, channelId) =>
    acceptsInbound(policy, { platform, id }, { type, userId, channelId })
  assert.equal(pass('alpha', 'first', 'private', 'u', 'dm-other'), true)
  assert.equal(pass('alpha', 'second', 'private', 'u', 'dm-other'), true)
  assert.equal(pass('beta', 'first', 'private', 'u', 'g'), false)
  assert.equal(pass('alpha', 'first', 'group', 'u', 'g'), false)
  assert.equal(pass('alpha', 'second', 'channel', 'u', 'g'), true)
  assert.equal(pass('alpha', 'second', 'channel', 'blocked', 'g'), false)
})

test('群与频道的前缀按原文匹配，只放行所选机器人的会话', () => {
  const bot = { platform: 'bilibili', id: 'bot' }
  const rule = (id) => ({ platform: bot.platform, botId: bot.id, id })
  const policy = {
    ...defaultInboundAccess,
    groups: ['fix:*', 'BV：*', 'a.b*'].map(rule),
    privateUsers: [rule('fix:*')],
    blacklistEnabled: true,
    blockedGroups: [rule('fix:blocked')],
    blockedUsers: [rule('blocked')],
  }
  const pass = (type, channelId, actor = bot, userId = channelId) =>
    acceptsInbound(policy, actor, { type, channelId, userId })
  for (const type of ['channel', 'group']) {
    for (const id of ['fix:', 'fix:new', 'BV：123', 'a.b/c']) assert.equal(pass(type, id), true, id)
    for (const id of ['prefix:1', 'FIX:new', 'BV:123', 'axb/c', 'fix:blocked'])
      assert.equal(pass(type, id), false, id)
    assert.equal(pass(type, 'fix:new', { ...bot, id: 'other' }), false)
    assert.equal(pass(type, 'fix:new', { ...bot, platform: 'other' }), false)
    assert.equal(pass(type, 'fix:new', bot, 'blocked'), false)
  }
  assert.equal(pass('private', 'fix:new'), false)
  policy.groups = [rule('*')]
  assert.equal(pass('group', 'other'), true)
  assert.equal(pass('channel', 'new'), true)
  assert.equal(pass('channel', ''), false)
  assert.equal(pass('private', 'other'), false)
  assert.equal(pass('channel', 'fix:blocked'), false)
})

test('旧配置关闭白名单时，仍只接受已列入名单的会话', () => {
  const gate = {
    ...defaultInboundAccess,
    limitGroups: false,
    limitPrivate: false,
    platformLimits: [{ platform: 'alpha', limitPrivate: true, limitGroups: false }],
    privateUsers: [{ platform: 'alpha', id: 'guest' }],
  }
  const allowed = (platform, userId) =>
    acceptsInbound(gate, { platform, id: 'b' }, { type: 'private', channelId: 'dm', userId })
  assert.equal(allowed('alpha', 'guest'), true)
  assert.equal(allowed('alpha', 'other'), false)
  assert.equal(allowed('beta', 'other'), false)
  gate.limitPrivate = true
  assert.equal(allowed('beta', 'other'), false)
})

test('通过权限配置保存的全局规则在插件事件、指令和中间件之前生效，主人和沙盒也受过滤', async (t) => {
  const dir = tempV2Dir(join(tmpdir(), 'aurabot-global-gate-'))
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  const fixture = createFakeDsh({ brain: async () => '' })
  t.after(() => {
    fixture.dispose()
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
    cleanupDir(dir)
  })
  const plugin = join(dir, 'modules', 'gate-probe')
  mkdirSync(plugin, { recursive: true })
  writeFileSync(
    join(plugin, 'package.json'),
    JSON.stringify({ name: 'gate-probe', main: 'index.mjs', aurabot: { api: 3 } }),
  )
  writeFileSync(
    join(plugin, 'index.mjs'),
    `
    export function apply(ctx) {
      const seen = []
      ctx.on('adapter/message', () => seen.push('adapter'))
      ctx.on('before-parse', () => seen.push('parse'))
      ctx.command('probe', () => { seen.push('command') })
      ctx.command('probe-admin').authority(5).action(() => {})
      ctx.middleware(() => { seen.push('middleware') })
      ctx.server.get('/seen', () => ({ seen }))
    }
  `,
  )
  writeFileSync(
    join(dir, 'config.json'),
    JSON.stringify({
      enabled: true,
      owners: [{ platform: 'alpha', userId: 'boss' }],
      modules: { 'gate-probe': { enabled: true } },
    }),
  )
  const { apply } = await import('../../packages/app/index.ts')
  await apply(fixture.ctx).ready
  const call = async (url, body) => (await fixture.call(url, body)).json()
  const read = async () => (await call('/ext/gate-probe/seen')).seen
  const send = (platform, type, userId, text = '/probe') =>
    call('/debug/adapter', {
      platform,
      ...(platform === 'sandbox' && { botId: 'sandbox-bot' }),
      type,
      userId,
      channelId: type === 'private' ? userId : 'room',
      text,
    })
  let sandbox = await call('/sandbox/status')
  for (let i = 0; i < 100 && !sandbox.connected; i++) {
    await new Promise((resolve) => setTimeout(resolve, 20))
    sandbox = await call('/sandbox/status')
  }
  assert.equal(sandbox.connected, true, sandbox.error)
  assert.ok(sandbox.url)
  async function commands(userId) {
    const res = await fetch(sandbox.url + '/_sandbox/commands?kind=group&userId=' + userId)
    return (await res.json()).map((command) => command.name)
  }
  const initial = (await call('/panel/config')).config.inboundAccess
  assert.equal(initial.limitGroups, true)
  assert.equal(initial.limitPrivate, true)
  assert.equal(initial.blacklistEnabled, false)
  assert.ok((await commands('admin')).includes('probe-admin'))
  assert.ok(initial.privateUsers.some((row) => row.platform === 'alpha' && row.id === 'boss'))
  await send('alpha', 'private', 'visitor')
  assert.deepEqual(await read(), [])
  assert.equal(
    (
      await call('/save', {
        inboundAccess: { ...initial, limitGroups: false, limitPrivate: false },
      })
    ).ok,
    true,
  )
  const guest = await (await fetch(sandbox.url + '/_sandbox/users', { method: 'POST' })).json()
  const adminCommands = await commands('admin')
  assert.ok(adminCommands.includes('probe-admin'), JSON.stringify(adminCommands))
  assert.ok((await commands(guest.id)).includes('probe'))
  assert.ok(!(await commands(guest.id)).includes('probe-admin'))
  const policy = {
    ...defaultInboundAccess,
    allBots: [],
    blacklistEnabled: true,
    limitGroups: true,
    limitPrivate: true,
    groups: [{ platform: 'alpha', id: 'BV：*' }],
    privateUsers: [{ platform: 'alpha', id: 'friend' }],
    blockedUsers: [{ platform: 'alpha', id: 'boss' }],
  }
  assert.equal((await call('/save', { inboundAccess: policy })).ok, true)
  assert.ok((await commands('admin')).includes('probe-admin'))
  await send('alpha', 'group', 'friend', 'hello')
  await send('alpha', 'private', 'boss')
  await send('alpha', 'private', 'owner-1')
  await send('beta', 'private', 'friend')
  assert.deepEqual(await read(), [])
  await send('alpha', 'private', 'friend')
  assert.deepEqual(await read(), ['adapter', 'parse', 'command'])
  await send('alpha', 'private', 'friend', 'hello')
  assert.equal((await read()).at(-1), 'middleware')
  const invalid = { ...policy, blockedUsers: [{ platform: '*', botId: 'wrong', id: 'boss' }] }
  assert.equal((await call('/save', { inboundAccess: invalid })).ok, false)
  assert.deepEqual((await call('/panel/config')).config.inboundAccess, policy)
})

test('沙盒的两个开关独立，关掉名单后保留规则，黑名单可屏蔽整个群', () => {
  const room = { platform: 'sandbox', id: 'sandbox-1' }
  const gate = { ...defaultInboundAccess, groups: [room], blockedGroups: [room] }
  const match = () =>
    acceptsInbound(
      gate,
      { platform: 'sandbox', id: 'bot' },
      { type: 'group', channelId: room.id, userId: 'admin' },
    )
  for (const [allow, deny, result] of [
    [false, false, true],
    [true, false, true],
    [false, true, false],
    [true, true, false],
  ]) {
    gate.limitGroups = allow
    gate.blacklistEnabled = deny
    assert.equal(match(), result)
  }
})

test('全账号白名单限定平台和机器人，覆盖群和私聊且服从黑名单', () => {
  const gate = {
    ...defaultInboundAccess,
    allBots: [{ platform: 'alpha', botId: 'bot' }],
    blacklistEnabled: true,
    blockedUsers: [{ platform: '*', id: 'blocked' }],
  }
  const pass = (platform, id, type, userId = 'user') =>
    acceptsInbound(gate, { platform, id }, { type, channelId: 'room', userId })
  for (const type of ['private', 'group', 'channel']) {
    assert.equal(pass('alpha', 'bot', type), true)
    assert.equal(pass('alpha', 'another', type), false)
    assert.equal(pass('other', 'bot', type), false)
    assert.equal(pass('alpha', 'bot', type, 'blocked'), false)
  }
})
