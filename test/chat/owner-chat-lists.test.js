import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTransport } from '../../packages/app/runtime/transport.ts'
import { createOwnerPairing } from '../../src/core/bot/owner-pairing.ts'
import { createIdentityDirectory } from '../../src/core/store/identity.ts'
import { normalize } from '../../src/core/config/index.ts'
import { apply as chatTools } from '../../packages/modules/chat-tools/index.ts'
import { createFakeDsh } from '../helpers/fake-dsh.js'
import { cleanupDir } from '../helpers/cleanup.js'

test('真实入站管线用同一份名单处理绑定、跨会话授权、黑名单和权限撤销', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-lists-'))
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  let cfg = normalize({ enabled: true, whitelistLevel: 'all' })
  const save = next => { cfg = normalize(next) }
  const directory = createIdentityDirectory(() => join(dir, 'identity.sqlite'), () => cfg)
  const pairing = createOwnerPairing(() => cfg, save)
  const bot = { platform: 'alpha', id: 'bot', selfId: 'self', status: 'online', async sendPrivateMessage() {},
    async getUserList() { return [{ nick: '小明', user: { id: 'guest' } }] } }
  const other = { ...bot, id: 'other' }
  let build, calls = 0, tools, senders
  chatTools({ tool: fn => { build = fn }, bots: { get: () => bot, list: () => [bot] }, chat: { available: true },
    root: { get config() { return cfg }, update(fn) { save(fn(cfg)) } }, require: () => directory })
  const transport = createTransport({ getConfig: () => cfg, directory, pairing, beforeMessage() {}, emit() {}, hasListeners: () => false,
    log: { warn() {}, error(...msg) { throw Error(msg.join(' ')) } },
    async respond(session) {
      calls++
      senders = [session.userId]
      tools = build({ chat: { kind: session.type, userId: session.userId }, target: session.target,
        sessionId:'s', session, actors: () => senders })
    },
  })
  t.after(() => {
    transport.closeQuoteHistory()
    directory.close()
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
    cleanupDir(dir)
  })
  const send = async (type, id, sender, account = bot, content = 'hi') => {
    const before = calls
    await transport.dispatchInbound(account, { type, channelId:id, userId:sender, content }, true)
    return calls !== before
  }
  const pm = sender => send('private', sender, sender)
  const group = sender => send('group', 'room', sender)
  const tool = name => tools.find(item => item.name === name)
  const allow = (kind,id,action='add') => tool('chat_whitelist').execute({ action, kind, id })
  const block = (kind,id,action='add') => tool('chat_blacklist').execute({ action, kind, id })
  assert.equal(await pm('boss'), false)
  await send('private','boss','boss',bot,pairing.issue('alpha','bot','self').code)
  assert.equal(await group('boss'), false)
  assert.equal(await pm('guest'), false)
  assert.equal(await pm('boss'), true)
  assert.equal((await allow('group','room')).ok, true)
  assert.equal((await allow('group','room')).ok, true)
  assert.equal(cfg.inboundAccess.groups.length, 1)
  assert.equal(await group('boss'), true)
  const members = bot.getUserList
  bot.getUserList = async () => [{nick:'小明',user:{id:'u1'}}, {nick:'小明',user:{id:'u2'}}]
  assert.equal((await tool('chat_whitelist').execute({action:'add',kind:'private',member_name:'小明'})).ok, false)
  assert.equal(await pm('u1'), false)
  bot.getUserList = members
  const byName = await tool('chat_whitelist').execute({action:'add',kind:'private',member_name:'小明'})
  assert.equal(byName.ok, true)
  const otherGroup = await allow('group','123456')
  assert.equal(otherGroup.ok, true)
  assert.doesNotMatch(JSON.stringify(otherGroup), /123456|room/)
  const scope = {platform:'alpha',botId:'bot'}
  directory.authorize(scope, { type:'group',channelId:'room',userId:'boss' }, 'admin', 4)
  assert.equal(await pm('admin'), false)
  await group('admin')
  assert.equal(tool('chat_whitelist'), undefined)
  assert.equal(tool('chat_blacklist'), undefined)
  assert.equal(await pm('guest'), true)
  assert.equal(tool('chat_whitelist'), undefined)
  await group('boss')
  senders = ['boss','guest']
  assert.equal((await block('private','guest')).ok, false)
  senders = ['boss']
  assert.equal((await block('private','boss')).ok, false)
  assert.equal((await block('private','guest')).ok, true)
  assert.equal(await pm('guest'), false)
  assert.equal(await group('guest'), false)
  assert.equal((await block('private','guest','remove')).ok, true)
  assert.equal(await pm('guest'), true)
  await pm('boss')
  directory.authorize(scope, {type:'private',userId:'boss',channelId:'boss'}, 'guest', 0)
  assert.equal(await pm('guest'), false)
  assert.equal((await block('private','guest','remove')).ok, true)
  assert.equal(await pm('guest'), true)
  await pm('boss')
  assert.equal((await block('group','room')).ok, true)
  assert.equal(await group('boss'), false)
  assert.equal((await block('group','room','remove')).ok, true)
  await group('boss')
  const stale = tool('chat_whitelist')
  assert.equal((await allow('group','here','remove')).ok, true)
  assert.equal((await stale.execute({action:'add',kind:'group',id:'another'})).ok,false)
  assert.equal(await group('boss'), false)
  await send('private','boss','boss',other,pairing.issue('alpha','other','self').code)
  assert.equal(await send('private','guest','guest',other), false)
  assert.equal(await send('group','123456','boss',other), false)
})

test('沙盒的 5 级账号可经已加载的插件管理名单，重载后仍生效', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-sandbox-lists-'))
  const previous = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  let host
  t.after(() => {
    host?.dispose()
    if (previous === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = previous
    cleanupDir(dir)
  })
  const { apply } = await import('../../packages/app/index.ts')
  const start = async () => {
    host = createFakeDsh({brain: async () => ''})
    const app = apply(host.ctx)
    await app.ready
    for (let i = 0; i < 100 && !app.bots.list().some(b => b.platform === 'sandbox' && b.status === 'online'); i++)
      await new Promise(resolve => setTimeout(resolve, 25))
    return app
  }
  const app = await start()
  const target = {type:'group',id:'test-room',platform:'sandbox',botId:'sandbox-bot'}
  const session = {authority:5}
  const where = { target, chat:{kind:'group',chatId:'group:test-room#sandbox/sandbox-bot'}, actors:()=>['admin'], session, sessionId:'sandbox-test' }
  const tool = app.modules.buildTools(where).find(row => row.name === 'chat_blacklist')
  assert.ok(tool)
  assert.equal((await tool.execute({action:'add',kind:'private',id:'test-guest'})).ok,true)
  host.dispose()
  const restarted = await start()
  const directory = restarted.modules.services.get('identity-directory')
  const message = {type:'group',channelId:'test-room',userId:'test-guest'}
  assert.equal(directory.authority(target,message),0)
  const unblock = restarted.modules.buildTools(where).find(row => row.name === 'chat_blacklist')
  assert.equal((await unblock.execute({action:'remove',kind:'private',id:'test-guest'})).ok,true)
  assert.equal(directory.authority(target,message),1)
})
