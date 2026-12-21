import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defineTool } from '../../src/tools/index.ts'

function makeTool(execute, render) {
  return defineTool({
    name: 'demo',
    description: '演示工具',
    execute,
    ...(render ? { render } : {}),
  })
}

const renderText = (tool, value) => tool.output.render({}, value)[0].text

test('成功且带 message：保持原样', () => {
  const tool = makeTool(async () => ({ ok: true, message: '已发送' }))
  assert.equal(renderText(tool, { ok: true, message: '已发送', extra: 1 }), '已发送')
})

test('成功但缺 message：回退展示数据字段，不再只剩 ✓', () => {
  const tool = makeTool(async () => ({ ok: true }))
  const text = renderText(tool, {
    ok: true,
    actor: { actorName: '小鲸鱼', roomId: 123, paused: false },
  })
  assert.notEqual(text, '✓')
  assert.match(text, /actorName/)
  assert.match(text, /小鲸鱼/)
  assert.match(text, /123/)
  assert.doesNotMatch(text, /"ok"/)
})

test('成功且无其他字段：仍是 ✓', () => {
  const tool = makeTool(async () => ({ ok: true }))
  assert.equal(renderText(tool, { ok: true }), '✓')
  assert.equal(renderText(tool, undefined), '✓')
})

test('成功带 warning：warning 一并展示，不再被吞', () => {
  const tool = makeTool(async () => ({ ok: true }))
  const text = renderText(tool, {
    ok: true,
    tools: [{ name: 'town_observe', description: '观察房间' }],
    warning: '镇服没有公布此玩法。',
  })
  assert.match(text, /town_observe/)
  assert.match(text, /镇服没有公布此玩法。/)
})

test('message 为空字符串时同样回退', () => {
  const tool = makeTool(async () => ({ ok: true }))
  const text = renderText(tool, { ok: true, message: '', roomId: 7 })
  assert.match(text, /roomId/)
  assert.match(text, /7/)
})

test('字符串结果直接展示', () => {
  const tool = makeTool(async () => '你好')
  assert.equal(renderText(tool, '你好'), '你好')
  assert.equal(renderText(tool, '  '), '✓')
})

test('失败路径不变', () => {
  const tool = makeTool(async () => ({ ok: false }))
  assert.equal(renderText(tool, { ok: false, message: '角色令牌失效' }), '✗ 角色令牌失效')
  assert.equal(renderText(tool, { ok: false }), '✗ 没成功')
})

test('超长结果截断并提示', () => {
  const tool = makeTool(async () => ({ ok: true }))
  const text = renderText(tool, { ok: true, blob: 'x'.repeat(9000) })
  assert.ok(text.length < 9000)
  assert.match(text, /已截断/)
})

test('自定义 render 优先于回退', () => {
  const tool = makeTool(
    async () => ({ ok: true, actor: {} }),
    () => [{ type: 'text', text: '自定义' }],
  )
  assert.equal(renderText(tool, { ok: true, actor: {} }), '自定义')
})

test('execute 抛错走失败渲染', async () => {
  const tool = makeTool(async () => {
    throw new Error('镇服返回 HTTP 500')
  })
  const result = await tool.execute({})
  assert.equal(result.ok, false)
  assert.match(result.message, /镇服返回 HTTP 500/)
  assert.equal(renderText(tool, result), '✗ 镇服返回 HTTP 500')
})

test('execute 返回的数据经渲染完整可见（town-fish mist_status 场景）', async () => {
  const tool = makeTool(async () => ({
    ok: true,
    actor: { actorId: 'a1', actorName: '小鲸鱼', roomId: null, seatKind: null, paused: false },
  }))
  const result = await tool.execute({})
  const text = renderText(tool, result)
  assert.match(text, /小鲸鱼/)
  assert.match(text, /roomId/)
})