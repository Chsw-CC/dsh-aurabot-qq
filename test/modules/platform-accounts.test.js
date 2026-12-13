import assert from 'node:assert/strict'
import test from 'node:test'
import { EventEmitter } from 'node:events'
import { apply } from '../../packages/modules/platform-accounts/index.ts'
import { createSessions } from '../../packages/modules/platform-accounts/sessions.ts'
import { checkOrigin } from '../../packages/modules/platform-accounts/sites.ts'

function fixture(t) {
  const controller = new AbortController()
  const cleanup = [],
    launches = [],
    sent = [],
    services = new Map()
  const bot = {
    platform: 'qq',
    id: 'one',
    selfId: '111',
    status: 'online',
    supports: () => true,
    async sendPrivateMessage(id, msg) {
      sent.push({ id, msg })
      return 'receipt'
    },
  }
  const ctx = {
    root: { config: { owners: [{ platform: 'qq', botId: 'one', userId: '99' }] } },
    scope: { isActive: true },
    signal: controller.signal,
    dataDir: (...p) => p.join('/'),
    puppeteer: {
      async launch(opts) {
        launches.push(opts)
        const page = Object.assign(new EventEmitter(), {
          url: () => 'about:blank',
          isClosed: () => false,
        })
        return Object.assign(new EventEmitter(), {
          pages: async () => [page],
          async close() {
            page.emit('close')
            this.emit('disconnected')
          },
        })
      },
    },
    server: { get() {}, post() {} },
    tool(builder) {
      ctx.builder = builder
    },
    accessOf: () => 'owner',
    bots: { get: () => bot },
    text: { sent: Boolean },
    get: (id) => services.get(id),
    require: (id) => services.get(id),
    provide: (id, impl) => services.set(id, impl),
    on: (event, fn) => {
      if (event === 'dispose') cleanup.push(fn)
    },
  }
  t.after(async () => {
    controller.abort()
    for (const dispose of cleanup) await dispose()
  })
  return { ctx, bot, controller, services, sent, launches }
}

test('仅允许指定站点，按平台隔离资料，同站并发互斥，取消与异常释放锁', async (t) => {
  const { ctx, launches, controller } = fixture(t)
  const service = createSessions(ctx)
  for (const url of [
    'http://www.douyin.com',
    'https://www.douyin.com.evil.invalid',
    'https://q@www.douyin.com',
    'file:///test',
  ])
    assert.throws(() => checkOrigin('抖音', url))
  assert.throws(() => service.status('__proto__'))
  await service.withPage('抖音', async (page) => {
    await assert.rejects(
      service.withPage('抖音', async () => {}),
      /正在使用/,
    )
    await assert.rejects(page.goto('https://example.com/'), /站外/)
    await service.withPage('小红书', async () => {})
  })
  await assert.rejects(
    service.withPage('抖音', async () => {
      throw Error('人工验证')
    }),
    /人工验证/,
  )
  assert.equal(service.status('抖音').busy, false)
  assert.ok(launches.every((r) => r.headless))
  assert.equal(launches[0].userDataDir, launches[2].userDataDir)
  assert.notEqual(launches[0].userDataDir, launches[1].userDataDir)
  controller.abort()
  await assert.rejects(
    service.withPage('抖音', async () => {}),
    { name: 'AbortError' },
  )
})

test('扫码只面向本轮绑定主人私聊，发送时复核身份，工具回执和状态不含二维码', async (t) => {
  const { ctx, services, sent } = fixture(t)
  let issued = 0
  services.set('bilibili-login', {
    issue: async () => {
      issued++
      return { image: 'data:image/png;base64,cHJpdmF0ZQ==', cancel() {} }
    },
  })
  apply(ctx)
  const where = {
    target: { platform: 'qq', botId: 'one', type: 'private', id: '99' },
    selfId: '111',
    session: { authority: 5, userId: '99', platformTurn: true },
    sourceMessage: (id) =>
      id === 'm' ? { text: '给我 B站 登录二维码', authority: 5, userId: '99' } : null,
  }
  for (const patch of [
    { target: { ...where.target, type: 'group' } },
    { session: { ...where.session, authority: 4 } },
    { session: { ...where.session, platformTurn: false } },
    { session: { ...where.session, userId: '88' } },
  ])
    assert.deepEqual(ctx.builder({ ...where, ...patch }), [])
  const [tool] = ctx.builder(where)
  assert.equal((await tool.execute({ site: 'B站', messageId: 'old' })).ok, false)
  assert.equal(issued, 0)
  const args = { site: 'B站', messageId: 'm' }
  const result = await tool.execute(args)
  assert.equal(result.ok, true)
  assert.doesNotMatch(JSON.stringify(result), /base64|cHJpdmF0ZQ/)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].id, '99')
  assert.equal((await tool.execute(args)).ok, false)
  assert.equal(issued, 1)
})

test('等待二维码时撤销主人权限，取消登录且不外发', async (t) => {
  const { ctx, services, sent } = fixture(t)
  let canceled = false
  services.set('bilibili-login', {
    issue: async () => {
      ctx.root.config.owners = []
      return {
        image: 'qr',
        cancel() {
          canceled = true
        },
      }
    },
  })
  apply(ctx)
  const [tool] = ctx.builder({
    target: { platform: 'qq', botId: 'one', type: 'private', id: '99' },
    selfId: '111',
    session: { authority: 5, userId: '99', platformTurn: true },
    sourceMessage: () => ({ text: 'B站扫码', authority: 5, userId: '99' }),
  })
  assert.equal((await tool.execute({ site: 'B站', messageId: 'm' })).ok, false)
  assert.equal(canceled, true)
  assert.equal(sent.length, 0)
})
