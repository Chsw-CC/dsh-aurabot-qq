import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../../packages/modules/module-wish/index.ts'
import { validateWishScript } from '../../packages/modules/module-wish/store.ts'

const VALID_CODE = `export const name = '测试小脚本'\nexport function apply(ctx) {\n  ctx.command('hi').action(() => 'hello')\n}\n`

function createHarness(dir, { loadError = '' } = {}) {
  const modulesDir = join(dir, 'modules')
  const dataRoot = join(dir, 'wish-data')
  let rootConfig = { modules: {} }
  let syncCount = 0
  let toolFactory = null
  let reminderFn = null
  const routes = new Map()
  let commandCount = 0
  let modStatus = () => {
    const list = []
    return list
  }

  const ctx = {
    config: { autoEnableOnApprove: true, allowChatApprove: true },
    dataDir: (...parts) => join(dataRoot, ...parts),
    logger: { info() {}, warn() {}, debug() {} },
    root: {
      get config() {
        return rootConfig
      },
      update(fn) {
        rootConfig = fn(rootConfig)
      },
    },
    get(serviceName) {
      if (serviceName === 'modules') {
        return {
          dir: () => modulesDir,
          sync: async () => {
            syncCount++
          },
          status: () => modStatus(),
        }
      }
      return undefined
    },
    server: {
      get(path, handler) {
        routes.set('GET ' + path, handler)
      },
      post(path, handler) {
        routes.set('POST ' + path, handler)
      },
      query(req) {
        return req?.query || {}
      },
      async body(req) {
        return req?.body || {}
      },
    },
    command() {
      commandCount++
      const chain = {
        description() {
          return chain
        },
        authority() {
          return chain
        },
        action() {
          return chain
        },
      }
      return chain
    },
    prompt: {
      turn(_, fn) {
        reminderFn = fn
      },
    },
    tool(factory) {
      toolFactory = factory
    },
    turnFromOwner: () => true,
  }

  const api = apply(ctx)
  modStatus = () => {
    const ids = []
    if (existsSync(join(modulesDir, 'daily-hi.js'))) {
      ids.push({
        id: 'daily-hi',
        error: loadError || undefined,
        running: !loadError,
      })
    }
    return ids
  }
  return {
    ctx,
    api,
    modulesDir,
    routes,
    getRootConfig: () => rootConfig,
    getSyncCount: () => syncCount,
    getCommandCount: () => commandCount,
    getTools: (where) => toolFactory(where),
    getReminder: (where) => reminderFn(where),
  }
}

test('validateWishScript 校验单文件 ESM 脚本 ID 与安全规则', () => {
  assert.equal(validateWishScript('daily-hi', VALID_CODE).ok, true)
  assert.equal(validateWishScript('BAD_ID', VALID_CODE).ok, false)
  assert.equal(validateWishScript('con', VALID_CODE).ok, false)
  assert.equal(validateWishScript('meme-wiki', VALID_CODE).ok, false)
  assert.equal(validateWishScript('no-apply', 'export const name = "x"').ok, false)
  assert.equal(
    validateWishScript('escape-up', `import x from '../secret.js'\n${VALID_CODE}`).ok,
    false,
  )
})

test('模块心愿单允许主人群聊和私聊，拒绝其他发言人', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-wish-'))
  try {
    const h = createHarness(dir)
    const groupOwner = {
      target: { type: 'group', id: 'g1' },
      chat: { kind: 'group' },
      session: { authority: 5, isPrivate: false, messageId: 'group-msg' },
    }
    const privateGuest = {
      target: { type: 'private', id: 'u2' },
      chat: { kind: 'private' },
      session: { authority: 1, isPrivate: true },
    }
    const privateOwner = {
      target: { type: 'private', id: 'u1' },
      chat: { kind: 'private' },
      session: { authority: 5, isPrivate: true, messageId: 'm1' },
    }

    assert.equal(h.getTools(groupOwner).length, 5)
    assert.deepEqual(h.getTools({ ...groupOwner, session: { authority: 5 } }), [])
    assert.ok(h.getReminder(groupOwner))
    assert.deepEqual(h.getTools({ ...groupOwner, session: { authority: 1 } }), [])
    assert.deepEqual(h.getTools({ ...groupOwner, session: { authority: 4 } }), [])
    assert.deepEqual(h.getTools(privateGuest), [])
    assert.equal(h.getReminder(privateGuest), '')

    const ownerTools = h.getTools(privateOwner)
    assert.equal(ownerTools.length, 5)
    assert.equal(h.getCommandCount(), 0)
    assert.ok(h.getReminder(privateOwner).includes('aura-tool-wish_propose'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('提案不直接落盘、禁止同轮自批、主人后续同意后写入 data/modules/<id>.js', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-wish-'))
  try {
    const h = createHarness(dir)
    const turn1 = {
      target: { type: 'private', id: 'u1' },
      chat: { kind: 'private' },
      sessionId: 's1',
      session: { authority: 5, isPrivate: true, messageId: 'm1' },
    }
    const tools1 = Object.fromEntries(
      h.getTools(turn1).map((t) => [t.name.replace(/^aura-tool-/, ''), t]),
    )

    const proposed = await tools1.wish_propose.execute({
      title: '每日打招呼',
      script_id: 'daily-hi',
      description: '提供 /hi 问候指令',
      code: VALID_CODE,
    })
    assert.equal(proposed.ok, true)
    assert.equal(existsSync(join(h.modulesDir, 'daily-hi.js')), false)

    const sameTurn = await tools1.wish_approve.execute({
      id: proposed.wish.id,
      owner_confirmed: true,
    })
    assert.equal(sameTurn.ok, false)
    assert.equal(existsSync(join(h.modulesDir, 'daily-hi.js')), false)

    const turn2 = {
      target: { type: 'private', id: 'u1' },
      chat: { kind: 'private' },
      sessionId: 's1',
      session: { authority: 5, isPrivate: true, messageId: 'm2' },
    }
    const tools2 = Object.fromEntries(
      h.getTools(turn2).map((t) => [t.name.replace(/^aura-tool-/, ''), t]),
    )
    const approved = await tools2.wish_approve.execute({
      id: proposed.wish.id,
      owner_confirmed: true,
    })
    assert.equal(approved.ok, true)
    assert.equal(existsSync(join(h.modulesDir, 'daily-hi.js')), true)
    assert.equal(readFileSync(join(h.modulesDir, 'daily-hi.js'), 'utf8'), VALID_CODE)
    assert.equal(h.getRootConfig().modules['daily-hi']?.enabled, true)
    assert.equal(h.getSyncCount(), 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('脚本加载失败时自动回滚文件与配置并标记 failed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-wish-'))
  try {
    const h = createHarness(dir, { loadError: 'SyntaxError: boom' })
    const proposeRoute = h.routes.get('POST /module-wish/propose')
    const approveRoute = h.routes.get('POST /module-wish/approve')
    const created = await proposeRoute({
      body: {
        title: '坏脚本',
        scriptId: 'daily-hi',
        description: '测试回滚',
        code: VALID_CODE,
      },
    })
    assert.equal(created.ok, true)

    mkdirSync(h.modulesDir, { recursive: true })
    writeFileSync(join(h.modulesDir, 'daily-hi.js'), '// old\nexport function apply() {}\n', 'utf8')
    const res = await approveRoute({ body: { id: created.wish.id } })
    assert.equal(res.ok, false)
    assert.equal(res.wish.status, 'failed')
    assert.match(res.wish.error, /SyntaxError/)
    assert.equal(
      readFileSync(join(h.modulesDir, 'daily-hi.js'), 'utf8'),
      '// old\nexport function apply() {}\n',
    )
    assert.equal(h.getRootConfig().modules['daily-hi'], undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
