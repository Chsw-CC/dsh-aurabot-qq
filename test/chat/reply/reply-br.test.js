import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseReply } from '../../../src/chat/reply/index.ts'

const texts = (r) => r.items.filter((i) => i.kind === 'text').map((i) => i.value)

test('常见 <br> 变体和普通换行一样拆成气泡', () => {
  assert.deepEqual(texts(parseReply('5070<br>5060ti 8g 显存是个坑')), [
    '5070',
    '5060ti 8g 显存是个坑',
  ])
  for (const br of ['<br>', '<br/>', '<BR >', '<br />']) {
    assert.deepEqual(texts(parseReply(`a${br}b`)), texts(parseReply('a\nb')))
  }
})

test('未闭合的 b 和 brk 丢弃到段尾，带属性的 br 按原文发送', () => {
  assert.deepEqual(parseReply('a<b>c').items, [{ kind: 'text', value: 'a' }])
  assert.deepEqual(parseReply('a<brk>b').items, [{ kind: 'text', value: 'a' }])
  assert.deepEqual(texts(parseReply('a<br class="x">b')), ['a<br class="x">b'])
})

test('和语音混排及语音里的换行都正确处理', () => {
  const r = parseReply('你好<br><voice>开头<br/>结尾</voice>')
  assert.deepEqual(texts(r), ['你好'])
  assert.deepEqual(
    r.items.filter((i) => i.kind === 'voice').map((i) => i.value),
    ['开头\n结尾'],
  )
})

test('代码示例中的字面量保持原样，示例外的 br 仍换行', () => {
  assert.deepEqual(texts(parseReply('例如 `<br>` 表示换行<br>结束')), [
    '例如 <br> 表示换行',
    '结束',
  ])
  assert.ok(
    texts(parseReply('示例：\n```html\n第一行<br>第二行\n```'))
      .join('\n')
      .includes('第一行<br>第二行'),
  )
})
