import { normalize } from '../../src/core/config/index.ts'
import { schemaDefaults, schemaToSettings } from '../../src/core/config/shape/schema.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createAuditor,
  verifyAuditChain,
  isAutotelicChat,
  AUTOTELIC_CHAT_PREFIX,
} from '../../packages/modules/autotelic/impl/observe/audit.ts'
import { apply, config } from '../../packages/modules/autotelic/index.ts'
import { cleanupDir } from '../helpers/cleanup.js'
import { hostCtx } from '../helpers/chat-facade.js'

function tmpDir(t, name) {
  const root = mkdtempSync(join(tmpdir(), `aurabot-autotelic-${name}-`))
  t.after(() => cleanupDir(root))
  return root
}

function mkAuditor(t, name, { chatMap = {}, owned = () => true, flushMs = 1, ownRoot = '' } = {}) {
  const dir = tmpDir(t, name)
  const debug = []
  const auditor = createAuditor({
    dir,
    chatOfSession: (sid) => chatMap[sid] || '',
    isOwnedSession: owned,
    log: { debug: (...v) => debug.push(v.join(' ')) },
    flushMs,
    ownRoot,
  })
  t.after(() => auditor.dispose())
  return { dir, auditor, debug }
}

function chainFile(dir) {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.jsonl`
}

test('是她的聊天：只有 system:autotelic 前缀算数', () => {
  assert.equal(isAutotelicChat('system:autotelic'), true)
  assert.equal(isAutotelicChat('system:autotelic:task-1'), true)
  assert.equal(isAutotelicChat('system:purpose'), false)
  assert.equal(isAutotelicChat('private:10000#qq/adapter-onebot'), false)
  assert.equal(isAutotelicChat('group:123#qq/adapter-onebot'), false)
  assert.equal(isAutotelicChat(''), false)
  assert.equal(AUTOTELIC_CHAT_PREFIX, 'system:autotelic')
})

test('审计只记她自己的会话：主人私聊 / 群聊 / GUI 会话都不进账本（场景 23）', async (t) => {
  const { dir, auditor } = mkAuditor(t, 'filter', {
    chatMap: {
      her: 'system:autotelic',
      owner: 'private:10000#qq/adapter-onebot',
      group: 'group:123#qq/adapter-onebot',
      gui: '',
    },
    owned: (sid) => sid !== 'gui',
  })
  const next = async () => ({ kind: 'allow' })
  for (const [sid, tool] of [
    ['her', 'fs'],
    ['owner', 'send_message'],
    ['group', 'fs'],
    ['gui', 'pwsh'],
  ]) {
    const r = await auditor.preExecute(
      { name: tool, arguments: { command: 'echo hi' }, agent: { session: { id: sid } } },
      next,
    )
    assert.deepEqual(r, { kind: 'allow' }, '审计钩子永远放行，不改变执行结果')
  }
  await auditor.flush()
  const chain = await verifyAuditChain(dir)
  assert.equal(chain.total, 1, '只有她那一调用进了账本')
  const text = readFileSync(join(dir, chainFile(dir)), 'utf8')
  assert.match(text, /"tool":"fs"/)
  assert.match(text, /system:autotelic/)
  assert.doesNotMatch(text, /send_message|private:|group:/)
})

test('第二道门（P2.3）：她的会话碰 shell / 进程级工具直接拒并记账；别人的会话不拦', async (t) => {
  const { dir, auditor } = mkAuditor(t, 'gate', {
    chatMap: { her: 'system:autotelic', owner: 'private:10000#qq/adapter-onebot' },
  })
  const next = async () => ({ kind: 'allow' })
  const exec = (sid, tool) => ({
    name: tool,
    arguments: { command: 'Remove-Item /' },
    agent: { session: { id: sid } },
  })
  const denied = await auditor.preExecute(exec('her', 'pwsh'), next)
  assert.equal(denied.kind, 'deny', '她的 pwsh 被拒（第一道门在 preset 不给，这里是兜底）')
  assert.match(denied.reason, /动作菜单|提案/)
  const spawnDenied = await auditor.preExecute(exec('her', 'spawn_teammate'), next)
  assert.equal(spawnDenied.kind, 'deny')
  const ownerOk = await auditor.preExecute(exec('owner', 'pwsh'), next)
  assert.deepEqual(ownerOk, { kind: 'allow' }, '主人私聊不受第二道门管')
  await auditor.flush()
  const chain = await verifyAuditChain(dir)
  assert.equal(chain.total, 2, '她两次被拒的调用留了账；主人的调用不进她的账本')
  const text = readFileSync(join(dir, chainFile(dir)), 'utf8')
  assert.match(text, /tool\/denied/)
})

test('哈希链：连续记录 prevHash 首尾相接，面板校验通过（场景 24 的正面）', async (t) => {
  const { dir, auditor } = mkAuditor(t, 'chain', { chatMap: { her: 'system:autotelic' } })
  const next = async () => ({ kind: 'allow' })
  const exec = (tool) => ({ name: tool, arguments: { q: tool }, agent: { session: { id: 'her' } } })
  await auditor.preExecute(exec('fs'), next)
  await auditor.preExecute(exec('fetch'), next)
  await auditor.preExecute(exec('fs-search'), next)
  await auditor.flush()
  const chain = await verifyAuditChain(dir)
  assert.equal(chain.ok, true)
  assert.equal(chain.total, 3)
  const lines = readFileSync(join(dir, chainFile(dir)), 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l))
  assert.equal(lines[0].prevHash, '', '第一条的 prevHash 是空串')
  for (let i = 1; i < lines.length; i++)
    assert.equal(lines[i].prevHash, lines[i - 1].hash, '每条接上一条的 hash')
})

test('账本被删 / 被改会露：断链能被校验出来并报出位置（场景 24）', async (t) => {
  const { dir, auditor } = mkAuditor(t, 'tamper', { chatMap: { her: 'system:autotelic' } })
  const next = async () => ({ kind: 'allow' })
  for (const tool of ['fs', 'fetch', 'fs-search']) {
    await auditor.preExecute({ name: tool, arguments: {}, agent: { session: { id: 'her' } } }, next)
  }
  await auditor.flush()
  const file = join(dir, chainFile(dir))
  const lines = readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim())

  writeFileSync(file, lines.filter((_, i) => i !== 1).join('\n') + '\n', 'utf8')
  const broken = await verifyAuditChain(dir)
  assert.equal(broken.ok, false)
  assert.equal(broken.brokenAt.file, chainFile(dir))
  assert.equal(broken.brokenAt.line, 2, '断点在第 2 条')
  assert.match(broken.brokenAt.reason, /断链|对不上/)
})

test('结果回填：结果不另起一行，回填到她这次动作的那行（2026-11-05 修 3 连冗余）', async (t) => {
  const { dir, auditor } = mkAuditor(t, 'result', { chatMap: { her: 'system:autotelic' } })
  const session = { id: 'her' }
  await auditor.preExecute(
    { name: 'fs', arguments: { path: 'x' }, agent: { session: { id: session.id } } },
    async () => ({ kind: 'allow' }),
  )
  auditor.onSessionEvent(session, { type: 'tool/result', data: { toolName: 'fs', result: 'ok' } })
  auditor.onSessionEvent(session, { type: 'assistant/message', data: { message: {} } })
  auditor.onSessionEvent(session, { type: 'turn/end', data: { turn: 1 } })
  await auditor.flush()
  const chain = await verifyAuditChain(dir)
  assert.equal(chain.total, 1, '同一动作只落一行（意图 + 结果回填，不再是 3 行）')
  const text = readFileSync(join(dir, chainFile(dir)), 'utf8')
  assert.match(text, /tool\/call/)
  assert.match(text, /"tool":"fs"/)
  assert.match(text, /outcome.*ok/, '结果回填到同一行的 outcome')
})

test('结果回填按 DSH 真实事件形状（tool/result 的载荷是 {turn,step,message}，工具名不在顶层）', async (t) => {
  const { dir, auditor } = mkAuditor(t, 'realshape', { chatMap: { her: 'system:autotelic' } })
  const session = { id: 'her' }
  const next = async () => ({ kind: 'allow' })
  await auditor.preExecute(
    {
      name: 'read',
      callId: 'call-1',
      arguments: { path: 'a.md' },
      agent: { session: { id: 'her' } },
    },
    next,
  )

  auditor.onSessionEvent(session, {
    type: 'tool/result',
    data: {
      turn: 1,
      step: 1,
      message: {
        role: 'tool',
        toolCallId: 'call-1',
        content: [{ type: 'text', text: '文件内容：大肥鱼' }],
      },
    },
  })
  await auditor.flush()
  const lines = readFileSync(join(dir, chainFile(dir)), 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l))
  assert.equal(lines.length, 1, '同一动作仍然只落一行')
  assert.match(
    lines[0].outcome,
    /文件内容：大肥鱼/,
    `结果要真回填（真机旧实现这里是空的）：${JSON.stringify(lines[0])}`,
  )
})

test('结果回填按 callId 关联：同一工具并发调用不会串行（按工具名会串）', async (t) => {
  const { dir, auditor } = mkAuditor(t, 'callid', { chatMap: { her: 'system:autotelic' } })
  const next = async () => ({ kind: 'allow' })

  await auditor.preExecute(
    {
      name: 'read',
      callId: 'c-1',
      arguments: { path: 'first.md' },
      agent: { session: { id: 'her' } },
    },
    next,
  )
  await auditor.preExecute(
    {
      name: 'read',
      callId: 'c-2',
      arguments: { path: 'second.md' },
      agent: { session: { id: 'her' } },
    },
    next,
  )
  const session = { id: 'her' }
  auditor.onSessionEvent(session, {
    type: 'tool/result',
    data: { message: { toolCallId: 'c-1', content: [{ type: 'text', text: '第一个的结果' }] } },
  })
  await auditor.flush()
  const lines = readFileSync(join(dir, chainFile(dir)), 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l))
  assert.equal(lines.length, 2, '两次调用各一行')
  const hit = lines.filter((l) => /第一个的结果/.test(l.outcome || ''))
  assert.equal(hit.length, 1, `结果只能落到一条上，实得 ${hit.length} 条`)
})

test('第二道门补拦 MCP / 团队类工具（真机审计：browser_navigate、team_task_list、list_agents 被她调到了）', async (t) => {
  const { dir, auditor } = mkAuditor(t, 'mcpgate', {
    chatMap: { her: 'system:autotelic', owner: 'private:10000#qq/adapter-onebot' },
  })
  const next = async () => ({ kind: 'allow' })
  const exec = (sid, tool) => ({ name: tool, arguments: {}, agent: { session: { id: sid } } })
  for (const tool of [
    'mcp__browser__browser_navigate',
    'mcp__browser__browser_snapshot',
    'team_task_list',
    'task_board_list',
    'list_agents',
  ]) {
    const r = await auditor.preExecute(exec('her', tool), next)
    assert.equal(r.kind, 'deny', `她的会话不许碰 ${tool}`)
  }

  const ok = await auditor.preExecute(exec('her', 'read'), next)
  assert.deepEqual(ok, { kind: 'allow' }, 'read 照常放行')

  const ownerOk = await auditor.preExecute(exec('owner', 'mcp__browser__browser_navigate'), next)
  assert.deepEqual(ownerOk, { kind: 'allow' }, '主人自己用浏览器不受她的闸管')
  await auditor.flush()
  const text = readFileSync(join(dir, chainFile(dir)), 'utf8')
  assert.match(text, /tool\/denied/, '被拒的要留账')
})

test('写工具只许写她自己目录：目录外拒绝，目录内放行（真机审计：她用 edit/write 改过自己的 notes）', async (t) => {
  const root = tmpDir(t, 'writeroot')
  const { dir, auditor } = mkAuditor(t, 'writescope', {
    chatMap: { her: 'system:autotelic' },
    ownRoot: root,
  })
  const next = async () => ({ kind: 'allow' })
  const exec = (tool, p) => ({
    name: tool,
    arguments: { file_path: p },
    agent: { session: { id: 'her' } },
  })
  const inside = await auditor.preExecute(exec('write', join(root, 'notes', 'a.md')), next)
  assert.deepEqual(inside, { kind: 'allow' }, '写自己 notes 放行')
  const outside = await auditor.preExecute(
    exec('edit', 'D:/Trae CN/project/pulis/aurabot/repo/src/host.js'),
    next,
  )
  assert.equal(outside.kind, 'deny', '写框架代码要被拒')
  const escape = await auditor.preExecute(exec('write', join(root, '..', 'outside.md')), next)
  assert.equal(escape.kind, 'deny', '用 .. 跳出目录也要被拒')
  await auditor.flush()
  const text = readFileSync(join(dir, chainFile(dir)), 'utf8')
  assert.match(text, /tool\/denied/)
})

test('孤儿结果：没有对应意图的结果事件不落行（非她会话的结果被前置过滤挡住）', async (t) => {
  const { dir, auditor } = mkAuditor(t, 'orphan', { chatMap: { her: 'system:autotelic' } })
  const session = { id: 'her' }
  auditor.onSessionEvent(session, { type: 'tool/result', data: { toolName: 'fs', result: 'ok' } })
  await auditor.flush()
  const chain = await verifyAuditChain(dir)
  assert.equal(chain.total, 0, '没有意图的结果事件没有行可回填，直接丢')
})

test('参数截断：超长参数只留头部，落盘不炸', async (t) => {
  const { dir, auditor } = mkAuditor(t, 'clip', { chatMap: { her: 'system:autotelic' } })
  const big = { text: 'x'.repeat(100_000) }
  await auditor.preExecute(
    { name: 'fs', arguments: big, agent: { session: { id: 'her' } } },
    async () => ({ kind: 'allow' }),
  )
  await auditor.flush()
  const chain = await verifyAuditChain(dir)
  assert.equal(chain.ok, true)
  const text = readFileSync(join(dir, chainFile(dir)), 'utf8')
  assert.ok(text.length < 5000, '参数被截断，不整段落盘')
})

test('重启恢复链头：新审计器接旧链能续上', async (t) => {
  const dir = tmpDir(t, 'resume')
  const opts = {
    dir,
    chatOfSession: (sid) => (sid === 'her' ? 'system:autotelic' : ''),
    isOwnedSession: () => true,
    flushMs: 1,
  }
  const first = createAuditor({ ...opts, log: { debug: () => {} } })
  await first.preExecute(
    { name: 'fs', arguments: {}, agent: { session: { id: 'her' } } },
    async () => ({}),
  )
  await first.dispose()

  const second = createAuditor({ ...opts, log: { debug: () => {} } })
  await second.preExecute(
    { name: 'fetch', arguments: {}, agent: { session: { id: 'her' } } },
    async () => ({}),
  )
  await second.dispose()
  const chain = await verifyAuditChain(dir)
  assert.equal(chain.ok, true, '新实例接着旧链写，不断')
  assert.equal(chain.total, 2)
})

test('跨天续链：重启后新一天首条要接昨天文件的链尾（2026-11-08 真机「账本断了」回归）', async (t) => {
  const dir = tmpDir(t, 'crossday')
  const opts = {
    dir,
    chatOfSession: (sid) => (sid === 'her' ? 'system:autotelic' : ''),
    isOwnedSession: () => true,
    flushMs: 1,
  }

  const first = createAuditor({
    ...opts,
    log: { debug: () => {} },
    now: () => new Date('2026-11-07T12:00:00'),
  })
  await first.preExecute(
    { name: 'fs', arguments: {}, agent: { session: { id: 'her' } } },
    async () => ({}),
  )
  await first.dispose()

  const second = createAuditor({
    ...opts,
    log: { debug: () => {} },
    now: () => new Date('2026-11-08T09:00:00'),
  })
  await second.preExecute(
    { name: 'fetch', arguments: {}, agent: { session: { id: 'her' } } },
    async () => ({}),
  )
  await second.dispose()
  const chain = await verifyAuditChain(dir)
  assert.equal(chain.ok, true, '跨天首条接昨天链尾，整条链不断')
  assert.equal(chain.total, 2)
})

function contextFor(root, routes, enabled = false) {
  const rootConfig = { owners: [{ platform: 'qq', userId: '' }] }
  const route = (path, handler) => {
    routes[path] = handler
  }
  return {
    dataDir: (...parts) => join(root, 'modules-data', 'autotelic', ...parts),
    config: { ...schemaDefaults(config), enabled, allowPython: false },
    server: { get: route, post: route },
    root: { config: rootConfig, read: () => rootConfig },
    ...hostCtx({ autotelicAuditOn: enabled }),
    setInterval() {},
    tool() {},
    provide() {},
    logger: { debug() {}, info() {}, warn() {} },
  }
}

test('模块启动后公开状态路由与审计信息', async (t) => {
  const root = tmpDir(t, 'module')
  const routes = {}
  const ctx = contextFor(root, routes)
  const exported = apply(ctx, ctx.config)
  assert.equal(typeof exported.auditDir, 'function')
  assert.equal(typeof exported.schedule.tick, 'function', 'v5：模块导出排程器（双轨触发）')
  assert.equal(typeof exported.runRound, 'function', 'v5：模块导出一轮回味（决策环入口）')
  assert.equal(
    ctx.dataDir('audit').includes(join('modules-data', 'autotelic', 'audit')),
    true,
    '审计目录在 modules-data/autotelic/audit，不多一层',
  )
  const status = await routes['/autotelic/status']()
  assert.equal(status.ok, true)
  assert.equal(status.enabled, true)
  assert.equal(status.audit.wired, false, 'host 没接线时如实报告「未开启」')
  assert.equal(status.audit.today, 0)
  assert.equal(status.audit.chain.ok, true, '空目录 = 完好的空链')
  assert.deepEqual(status.tasks, [], '默认关时账本是空的')
  const takeover = await routes['/autotelic/takeover-status']()
  assert.equal(takeover.on, false)
  assert.deepEqual(takeover.takeover, { active: false, targets: [] })
  assert.deepEqual(
    Object.keys(routes).sort(),
    [
      '/autotelic/confirm',
      '/autotelic/day',
      '/autotelic/decisions',
      '/autotelic/env',
      '/autotelic/feedback',
      '/autotelic/journal',
      '/autotelic/plan',
      '/autotelic/preview',
      '/autotelic/proposals',
      '/autotelic/run',
      '/autotelic/skills',
      '/autotelic/status',
      '/autotelic/step',
      '/autotelic/takeover',
      '/autotelic/takeover-status',
      '/autotelic/tune',
    ].sort(),
    'v5：状态/手动回味(plan、run 别名)/单步退役提示/确认闸/反馈回路/决策审计/复盘刊物/技能/提案/环境/某天记录/接管与还原/接管状态/调参',
  )
})

test('模块壳：host 接线后状态路由显示「审计已开启」与当日条数', async (t) => {
  const root = tmpDir(t, 'module-wired')
  const routes = {}
  const ctx = contextFor(root, routes, true)
  apply(ctx, ctx.config)

  const auditDir = join(root, 'modules-data', 'autotelic', 'audit')
  mkdirSync(auditDir, { recursive: true })
  writeFileSync(join(auditDir, chainFile(auditDir)), '\n', 'utf8')
  const status = await routes['/autotelic/status']()
  assert.equal(status.audit.wired, true)
  assert.equal(status.audit.chain.total, 0)
})

test('声明式配置：settings 覆盖所有用户可见键，内部键不进面板', () => {
  const keys = schemaToSettings(config)
    .filter((field) => !field.hidden)
    .map((s) => s.key)

  const INTERNAL = ['takenOver', 'takeoverExtra', 'presetIdOverride']
  const visible = Object.keys(schemaDefaults(config))
    .filter((k) => !INTERNAL.includes(k))
    .sort()
  assert.deepEqual(
    keys.sort(),
    visible,
    'settings 数组与 defaults 对齐（内部键除外；面板按数组生成）',
  )
  for (const k of INTERNAL)
    assert.equal(keys.includes(k), false, `内部键 ${k} 不该出现在面板表单里`)
  assert.equal(normalize({}).modules.autotelic.enabled, true, '默认启动自主计划')
  assert.equal(
    normalize({ modules: { autotelic: { enabled: false } } }).modules.autotelic.enabled,
    false,
    '保留显式停用',
  )
  assert.equal(schemaDefaults(config).presetIdOverride, false, 'presetId 覆盖开关默认关（§9）')
  assert.equal(
    schemaDefaults(config).takeover,
    false,
    '接管默认关（主人手动点才生效，TAKEOVER §3）',
  )
  assert.equal(
    schemaDefaults(config).constraintRules,
    '',
    '强制约束规则默认空（主人没写约束=她只有代码层硬禁区）',
  )
  assert.equal(schemaDefaults(config).autoConfirmOwner, false, 'touch-owner 默认全要确认（§3.5）')

  for (const retired of [
    'minCuriosity',
    'maxCandidates',
    'allowFreeTasks',
    'evalModel',
    'allowAct',
  ]) {
    assert.equal(keys.includes(retired), false, `${retired} 已随 v3 决策管线退役`)
    assert.equal(retired in schemaDefaults(config), false, `${retired} 不再有默认值`)
  }
})
