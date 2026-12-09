import test from 'node:test'
import assert from 'node:assert/strict'
import { find, loadPanel, text } from '../helpers/panel-render.js'

test('输出风格控制页面可从内置插件打开；人机味开关独立保存、含现在就修改一版演示按钮，推送策略仍读原接口', async () => {
  const { render, panelTest, calls, setReply } = loadPanel([
    'OutputStyle',
    'outputStylePages',
    'pluginTab',
  ])
  assert.equal(panelTest.pluginTab('output-style'), 'output-style')
  assert.equal(panelTest.outputStylePages['output-style'], panelTest.OutputStyle)
  let draft = { ext: { outboundPolicy: { tier: 'broker' }, purpose: { enabled: true } } }
  const view = () =>
    render('OutputStyle', {
      draft,
      setDraft: (edit) => {
        draft = edit(draft)
      },
      toast() {},
    }).tree
  const button = (tree, label) =>
    find(tree, (node) => node.props?.role === 'switch' && node.props['aria-label'] === label)
  setReply({ ok: true, view: { headline: '策略已就绪', tier: 'broker', activeMode: 'auto' } })
  const initial = view()
  assert.ok(calls.some((call) => call.url.endsWith('/panel/outbound-policy')))
  const initialText = text(initial)
  assert.doesNotMatch(initialText, /添加梗知识库/, '梗知识库已拆分为独立内置插件')
  assert.match(initialText, /现在就修改一版/, '应提供实时生成对比按钮')
  const tone = button(initial, '去掉模型的人机味')
  assert.equal(tone.props['aria-checked'], true)
  tone.props.onClick()
  assert.deepEqual(JSON.parse(JSON.stringify(draft.ext)), {
    purpose: { enabled: true },
    outboundPolicy: { tier: 'broker' },
    'output-style': { toneEnabled: false },
  })
  await new Promise((resolve) => setImmediate(resolve))
  const page = text(view())
  const sequence = ['插件主动推送策略 · 所有账号', '去掉模型的人机味'].map((label) =>
    page.indexOf(label),
  )
  assert.ok(sequence.every((index, i) => index >= 0 && (!i || index > sequence[i - 1])))
})
