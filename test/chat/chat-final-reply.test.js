// 回归：一轮结束时只发最后一条 assistant 消息的文字；带工具调用的过程性发言不能当回复补发。
// 否则模型在调工具前写的计划/心里话（例如「我先想想怎么回」）会被原样发到 QQ。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assistantReplyText } from '../../packages/modules/chat/hub.ts'

const msg = (content) => ({ content })

test('只取 text 块：reasoning 块不外发', () => {
  assert.equal(assistantReplyText(msg([{ type: 'reasoning', text: '心里想：先哄一下' }, { type: 'text', text: '嗯 好' }])), '嗯 好')
})

test('带工具调用的过程性发言不算回复', () => {
  assert.equal(assistantReplyText(msg([{ type: 'text', text: '我先想想怎么回' }, { type: 'tool-call', name: 'x', arguments: '{}' }])), '')
  assert.equal(assistantReplyText(msg([{ type: 'tool_use', name: 'x' }])), '')
})

test('空消息 / 空文字返回空（宁可沉默，不拿上一条补）', () => {
  assert.equal(assistantReplyText(null), '')
  assert.equal(assistantReplyText({}), '')
  assert.equal(assistantReplyText(msg([])), '')
  assert.equal(assistantReplyText(msg([{ type: 'text', text: '   ' }])), '')
})

test('多个 text 块按行拼接', () => {
  assert.equal(assistantReplyText(msg([{ type: 'text', text: '第一行' }, { type: 'text', text: '第二行' }])), '第一行\n第二行')
})

test('带工具调用但明确用 ⟦REPLY⟧ 标了要发的话：放行', () => {
  const marked = '⟦REPLY⟧我去看看有没有新版本。⟦/REPLY⟧'
  assert.equal(assistantReplyText(msg([{ type: 'text', text: marked }, { type: 'tool-call', name: 'x', arguments: '{}' }])), marked)
})

test('带工具调用、只有半个标记：仍然不放行', () => {
  assert.equal(assistantReplyText(msg([{ type: 'text', text: '⟦REPLY⟧只有开头' }, { type: 'tool-call', name: 'x' }])), '⟦REPLY⟧只有开头')
  assert.equal(assistantReplyText(msg([{ type: 'text', text: '没有标记的过程话' }, { type: 'tool-call', name: 'x' }])), '')
})

test('工具步骤只取完整的 Satori 正文，严格标记模式保留原有限制', () => {
  const call = { type: 'tool_use', name: 'send_file' }
  const frame = '<message>第一条</message><message>第二条</message>'
  const message = msg([{ type: 'text', text: '注释' + frame + '备注' }, call])
  assert.equal(assistantReplyText(message), frame)
  assert.equal(assistantReplyText(message, false), '')
  assert.equal(assistantReplyText(msg([{ type: 'text', text: '`<message>示例</message>`' }, call])), '')
  assert.equal(assistantReplyText(msg([{ type: 'text', text: '<message>未完成' }, call])), '')
})
