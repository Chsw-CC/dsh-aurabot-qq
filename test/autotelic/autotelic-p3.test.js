// 自驱引擎 P3/P4：Python 探测与脚本（不许写死解释器名）、技能库（复现 2 次才学会）、
// 用户模块写入（写不到框架）、她的工具面（只在她的会话出现）、想说一句（不直发，交治理）。
// 场景对照 §5：16~18（fake 注入探测）、19（超时杀）、12（技能）、13（工具清单没有框架类工具）、
// 11（想说不直发）、15（用户模块降级口径）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, rmSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runPython } from '../../packages/modules/autotelic/impl/exec/python.ts'
import { createSkills, writeUserModule } from '../../packages/modules/autotelic/impl/feedback/skills.ts'
import { apply } from '../../packages/modules/autotelic/index.ts'
import { cleanupDir } from '../helpers/cleanup.js'

test('跑脚本：敏感 env 不继承（白名单制）；stdout 截断落盘；空的解释器直接拒', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-py-'))
  t.after(() => cleanupDir(root))
  // 空解释器 / 空脚本 / 超大脚本
  assert.match((await runPython({ dir: root, pythonBin: '', code: 'x=1' })).error, /没有可用/)
  assert.match((await runPython({ dir: root, pythonBin: 'python', code: '  ' })).error, /脚本是空的/)
  assert.match((await runPython({ dir: root, pythonBin: 'python', code: 'x=1' + 'a'.repeat(300 * 1024) })).error, /太大/)
  // fake spawn：校验白名单 env + 正常跑完落输出
  const captured = {}
  const fakeChild = () => ({
    stdout: { on: () => {} },
    stderr: { on: () => {} },
    on: (ev, fn) => { if (ev === 'close') setTimeout(() => fn(0), 5) },
    kill: () => {},
  })
  const r = await runPython({
    dir: root, pythonBin: 'python', code: 'print(1)',
    spawnFn: (bin, args, opts) => { captured.bin = bin; captured.env = opts.env; return fakeChild() },
  })
  assert.equal(r.ok, true)
  assert.equal(captured.env.PYTHONIOENCODING, 'utf-8')
  assert.equal(captured.env.SESSDATA, undefined, 'B 站 cookie 不给她')
  assert.equal(captured.env.imageGen_apiKey, undefined)
  cleanupDir(root)
})

test('跑脚本超时（场景 19）：到点 kill，ok=false，不悬挂', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-py-timeout-'))
  t.after(() => cleanupDir(root))
  let killed = false
  const fakeChild = () => ({
    stdout: { on: () => {} },
    stderr: { on: () => {} },
    on: (ev, fn) => { if (ev === 'close') setTimeout(() => fn(1), 800) }, // 慢脚本
    kill: () => { killed = true },
  })
  const r = await runPython({ dir: root, pythonBin: 'python', code: 'while True: pass', timeoutMs: 300, spawnFn: () => fakeChild() })
  assert.equal(killed, true, '超时被杀')
  assert.equal(r.ok, false)
  assert.equal(r.timedOut, true)
  cleanupDir(root)
})

test('技能库（场景 12）：连续 2 次成功 → learned；失败 3 次 → 退役；learned 连败 3 次降回候选', () => {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-skill-'))
  const sk = createSkills(root)
  assert.match(sk.save({ id: 'Bad_ID', script: 'x=1' }).why, /id/)
  assert.equal(sk.save({ id: 'flip', title: '翻页', script: 'print(1)' }).ok, true)
  assert.equal(sk.get('flip').status, 'candidate', '一次成功只是候选')
  sk.recordRun('flip', true)
  const learned = sk.recordRun('flip', true)
  assert.equal(learned.status, 'learned', '复现 2 次才学会')
  // learned 连败 3 次 → 降回候选
  sk.recordRun('flip', false); sk.recordRun('flip', false)
  const degraded = sk.recordRun('flip', false)
  assert.equal(degraded.status, 'candidate', 'learned 也会掉级')
  // 候选连败 3 次 → 退役
  sk.recordRun('flip', false); sk.recordRun('flip', false)
  const retired = sk.recordRun('flip', false)
  assert.equal(retired.status, 'retired')
  assert.equal(sk.list().find((x) => x.id === 'flip').status, 'retired')
  cleanupDir(root)
})

test('用户模块（场景 15）：id 合法性 / 必须具名导出 apply / 不许往外 import；落盘为单文件 <id>.js', () => {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-usermod-'))
  assert.match(writeUserModule({ dir: root, id: 'Bad!', code: 'export function apply() {}' }).why, /id/)
  assert.match(writeUserModule({ dir: root, id: 'helper', code: 'const x = 1' }).why, /apply/)
  assert.match(writeUserModule({ dir: root, id: 'helper', code: "import { x } from '../../../src/core/config.js'\nexport function apply() {}" }).why, /不许 import/)
  const ok = writeUserModule({ dir: root, id: 'kuaishou', code: 'export const name = "快手"\nexport function apply(ctx) {}' })
  assert.equal(ok.ok, true)
  assert.match(ok.note, /不可用.*面板|人工清理|回退内置/)
  assert.ok(existsSync(join(root, 'kuaishou.js')))
  cleanupDir(root)
})

// ---------- 她的工具面 ----------

function mkApi(t, { settings = {}, chatId = 'system:autotelic', submit = null, python = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'aurabot-tools-'))
  t.after(() => cleanupDir(root))
  const routes = {}
  let toolBuilder = null
  const api = {
    dataDir: (...parts) => join(root, 'modules-data', 'autotelic', ...parts),
    settings: () => ({ enabled: true, allowPython: true, allowUserModules: true, budgetActionsPerHour: 99, scriptTimeoutMs: 60000, quietFrom: '', quietTo: '', ...settings }),
    route: (p, fn) => { routes[p] = fn },
    tool: (builder) => { toolBuilder = builder },
    defineTool: (def) => def,
    every: () => {},
    config: () => ({ owners: [{ platform: 'qq', userId: '123' }] }),
    log: { info: () => {}, warn: () => {}, debug: () => {} },
    core: {
      hub: { runSystemTurn: async () => '[]', chatLogDays: () => [], chatLogOf: () => [] },
      autotelicAudit: { note: () => {}, status: () => ({ today: 0 }) },
      http: { body: async () => ({}) },
    },
    proactive: { submit: submit || (async () => ({ deliveryId: 'd1', state: 'pending' })) },
    python,
  }
  apply({
    ...api, config: { ...api.settings(), awakeFrom:0, awakeTo:24, ...settings },
    root: { config:api.config() }, chat:{ ...api.core.hub, get modules() { return api.core.modules } }, get:key=>key === 'autotelic-audit' ? api.core.autotelicAudit : null,
    provide(){}, server:{ get:api.route, post:api.route, body:api.core.http.body }, logger:api.log, setInterval:api.every,
  }, {})
  const tools = toolBuilder ? (toolBuilder({ chat: { chatId } }) || []) : []
  return { root, api, routes, tools, call: async (name, args) => { const tl = tools.find((x) => x.name === name); if (!tl) return { ok: false, message: `没有工具 ${name}` }; return tl.execute(args || {}) } }
}

test('工具面只在她的会话出现；主人的会话一个都拿不到', async (t) => {
  const hers = mkApi(t, {})
  assert.equal(hers.tools.length >= 6, true, `她的会话拿到 ${hers.tools.length} 个工具`)
  for (const tl of hers.tools) assert.equal(tl.name.startsWith('autotelic_'), true, `工具名都带 autotelic_ 前缀（${tl.name}）`)
  for (const bad of ['bash', 'pwsh', 'spawn_teammate', 'send_message', 'fs_write_framework']) {
    assert.equal(hers.tools.some((x) => x.name === bad), false, `工具清单里永远没有 ${bad}（场景 13）`)
  }
  const owners = mkApi(t, { chatId: 'private:123#qq/adapter-onebot' })
  assert.equal(owners.tools.length, 0, '主人的私聊里这些工具不出现')
})

test('autotelic_note：写到她自己目录（L1-b 记账）', async (t) => {
  const { call, root } = mkApi(t, {})
  const r = await call('autotelic_note', { title: '竖屏转法', text: '裁切最省事' })
  assert.equal(r.ok, true)
  const notesDir = join(root, 'modules-data', 'autotelic', 'notes')
  assert.ok(existsSync(notesDir))
  const file = readFileSync(join(notesDir, readdirSync(notesDir)[0]), 'utf8')
  assert.match(file, /裁切最省事/)
})

test('autotelic_run_python：能力关了就拒；探测不到 Python 也优雅降级（场景 18）', async (t) => {
  const off = mkApi(t, { settings: { allowPython: false } })
  const r0 = await off.call('autotelic_run_python', { code: 'print(1)' })
  assert.match(r0.message, /允许跑 Python/)
  const none = mkApi(t, { python: { detect: () => null } })
  const r1 = await none.call('autotelic_run_python', { code: 'print(1)' })
  assert.equal(r1.ok, false)
  assert.match(r1.message, /没有可用 Python|这项能力关闭/)
})

test('autotelic_propose_say（场景 11）：安静时段先攒着不 submit；平时交治理；unsupported/dropped 都优雅', async (t) => {
  // 安静时段：攒着，submit 不被调
  // 坑：早先这里写死 awakeFrom:2/awakeTo:3 假定「此刻在安静时段」，CI 跑在 UTC 时
  // 当地小时可能正好落在 2~3 点，用例就翻脸。改成按当前小时相对取值：
  // 醒着窗口 = now+2 ~ now+3（跨天自动绕圈），那么安静窗口必然包含「现在」。
  const h = new Date().getHours()
  const awakeFrom = (h + 2) % 24
  const awakeTo = (h + 3) % 24
  let submits = 0
  const quiet = mkApi(t, { settings: { awakeFrom, awakeTo }, submit: async () => { submits++; return { state: 'pending' } } })
  const rq = await quiet.call('autotelic_propose_say', { text: '今天学会了裁切' })
  assert.equal(rq.ok, true)
  assert.match(rq.message, /攒着/)
  assert.equal(submits, 0, '安静时段绝不直发')
  assert.ok(existsSync(join(quiet.root, 'modules-data', 'autotelic', 'say-pending.json')), '攒的话落了盘（留痕）')
  // 平时：交治理
  // 同样的坑：默认醒着窗口 8~23 点，CI 在 UTC 下可能正好跑在安静时段 →
  // 这三例显式设全天窗口（start===end 视为不启用安静时段），与运行时刻解耦。
  const allDay = { awakeFrom: 0, awakeTo: 24 }
  const normal = mkApi(t, { settings: allDay, submit: async () => { submits++; return { deliveryId: 'd1', state: 'pending' } } })
  const rn = await normal.call('autotelic_propose_say', { text: '想跟你说件事' })
  assert.equal(rn.ok, true)
  assert.match(rn.message, /出站治理/)
  // unsupported：主人还没开 broker 档 → 优雅提示，不炸
  const unsup = mkApi(t, { settings: allDay, submit: async () => ({ deliveryId: null, state: 'unsupported' }) })
  const ru = await unsup.call('autotelic_propose_say', { text: 'hi' })
  assert.match(ru.message, /broker/)
  // dropped：治理没放行 → 说清楚，不假装发了
  const dropped = mkApi(t, { settings: allDay, submit: async () => ({ deliveryId: null, state: 'dropped', reason: 'quiet' }) })
  const rd = await dropped.call('autotelic_propose_say', { text: 'hi' })
  assert.match(rd.message, /没放行/)
})

test('autotelic_write_module：关了就拒；写好了提示热加载与降级口径（场景 15）', async (t) => {
  const off = mkApi(t, { settings: { allowUserModules: false } })
  const r0 = await off.call('autotelic_write_module', { id: 'helper', code: 'export function apply() {}' })
  assert.match(r0.message, /允许写用户模块/)
  const okCase = mkApi(t, {})
  okCase.api.core.modules = { dir: () => join(okCase.root, 'modules') }
  const r1 = await okCase.call('autotelic_write_module', { id: 'helper', code: 'export const name = "助手"\nexport function apply(ctx) {}' })
  assert.equal(r1.ok, true, r1.message)
  assert.match(r1.message, /热加载|回退内置|不可用/)
  assert.ok(existsSync(join(okCase.root, 'modules', 'helper.js')))
})

test('提案通道（P4.4）：写 proposals/*.md，面板可列', async (t) => {
  const { call, routes, root } = mkApi(t, {})
  const r = await call('autotelic_propose', { title: '想要截图工具', body: '理由……' })
  assert.equal(r.ok, true)
  const list = await routes['/autotelic/proposals']()
  assert.equal(list.ok, true)
  assert.equal(list.list.length, 1)
  assert.ok(existsSync(join(root, 'modules-data', 'autotelic', 'proposals')))
})
