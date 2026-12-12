import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseReply, itemsToLine } from '../../../src/chat/reply/index.ts'

const kinds = (r) => r.items.map((i) => [i.kind, i.value])

test('<text> 里面的内容当普通文字，标签本身不外泄', () => {
  const r = parseReply('<text>好哦，文件给你递过来啦</text>', {})
  assert.equal(r.silent, false)
  assert.deepEqual(kinds(r), [['text', '好哦，文件给你递过来啦']])
})

test('缺省的 text 与显式 <text> 混排时顺序不变', () => {
  const r = parseReply('先说一句\n<text>再说一句</text>', {})
  assert.deepEqual(kinds(r), [
    ['text', '先说一句'],
    ['text', '再说一句'],
  ])
})

test('落单的 <text> / </text> 也当噪声去掉', () => {
  assert.deepEqual(kinds(parseReply('</text>你好<text>', {})), [['text', '你好']])
})

test('<file> 解析成文件条目，name 可选', () => {
  const r = parseReply('<text>给你</text>\n<file>file:///D:/x/report.pdf</file>', {})
  assert.deepEqual(kinds(r), [
    ['text', '给你'],
    ['file', 'file:///D:/x/report.pdf'],
  ])
  assert.equal(r.items[1].name, '')

  const named = parseReply('<file name="报表.pdf">file:///D:/x/report.pdf</file>', {})
  assert.deepEqual(kinds(named), [['file', 'file:///D:/x/report.pdf']])
  assert.equal(named.items[0].name, '报表.pdf')
})

test('只有 <file> 的回复不算沉默', () => {
  assert.equal(parseReply('<file>https://example.com/a.zip</file>', {}).silent, false)
})

test('itemsToLine 把文件条目写成可读文本', () => {
  assert.equal(itemsToLine([{ kind: 'file', value: '/tmp/a.zip', name: 'a.zip' }]), '[文件] a.zip')
})

test('Satori message 元素各发一条，显式换行属于本条，空元素只作边界', () => {
  const raw =
    '前文<message/><message>第一行<br/>第二行 &amp; 朋友</message>\n<message></message><message>另一条</message>'
  assert.deepEqual(kinds(parseReply(raw)), [
    ['text', '前文'],
    ['text', '第一行\n第二行 & 朋友'],
    ['text', '另一条'],
  ])
})

test('保留显式消息里的普通竖线、转义后的标签和代码示例', () => {
  assert.deepEqual(kinds(parseReply('<message><text>我</text><b>知道</b>了</message>')), [
    ['text', '我知道了'],
  ])
  assert.deepEqual(kinds(parseReply('<message>A ||| B 和 &lt;message&gt;</message>')), [
    ['text', 'A ||| B 和 <message>'],
  ])
  assert.deepEqual(kinds(parseReply('`<message>例子</message>`|||真的')), [
    ['text', '<message>例子</message>'],
    ['text', '真的'],
  ])
})

test('Satori 的引用、提及和图片进入已有的发送链路', () => {
  const r = parseReply(
    '<message><quote id="abc-12"/><at id="alice"/> 你好</message><message><img src="https://example.org/x.png"/></message>',
  )
  assert.deepEqual(r.items, [
    { kind: 'text', value: '<at:alice> 你好', replyTo: 'id:abc-12' },
    { kind: 'image', value: 'https://example.org/x.png' },
  ])
  assert.deepEqual(kinds(parseReply('<message><sticker name="开心"/></message>')), [
    ['sticker', '开心'],
  ])
  assert.deepEqual(kinds(parseReply('<message><sticker id="asset-1"/></message>', { modelReply: true })), [
    ['sticker', 'id:asset-1'],
  ])
})

test('模型和工具用声明保留属性、缩进与附件，仅执行实例自有的标签', () => {
  const tag = 'demo:infoCard'
  const declared = Object.assign(Object.create({ 'other:action': {} }), {
    [tag]: { description: '显示排版内容。', example: '<message><demo:infoCard/></message>' },
  })
  const body = '第一行\n    四格缩进\n\n\n第二段 & 说明'
  const xml =
    '<message>前<' +
    tag +
    ' title="A  &amp;  B">' +
    body.replace('&', '&amp;') +
    '</' +
    tag +
    '><img src="https://example.org/a"/><other:action/><constructor/>后</message>'
  for (const modelReply of [true, false]) {
    const [item] = parseReply(xml, { modelReply, replyElements: declared }).items
    assert.deepEqual(
      item.value.map((el) => el.type),
      ['text', tag, 'image', 'text'],
    )
    assert.equal(item.value[1].attrs.title, 'A  &  B')
    assert.equal(item.value[1].children[0].attrs.content, body)
    const code = [
      '<message>示例',
      '```xml',
      '<demo:infoCard title="示例"/>',
      '```',
      '</message>',
    ].join('\n')
    const literal = parseReply(code, { modelReply, replyElements: declared }).items
    assert.equal(literal.length, 1)
    assert.equal(literal[0].kind, 'text')
    assert.match(literal[0].value, /<demo:infoCard title="示例"\/>/)
  }
})

test('显式的多条消息保持边界；指定语音时不朗读消息外壳', () => {
  const six = Array.from({ length: 6 }, (_, i) => '<message>第' + i + '条</message>').join('')
  assert.equal(parseReply(six).items.length, 6)
  assert.deepEqual(kinds(parseReply('<message>晚安</message>', { voice: true })), [
    ['voice', '晚安'],
  ])
})
