import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanupDir } from '../helpers/cleanup.js'
import { BUILTINS } from '../../packages/index.ts'
import { apply } from '../../packages/modules/output-style/index.ts'
import { toneSettings } from '../../packages/modules/output-style/settings.ts'
import { rewriteDraft, maxDraftLength } from '../../packages/modules/output-style/tone/draft.ts'
import { registerOutboundPolicyRoutes } from '../../packages/modules/output-style/outbound-policy.ts'

const enabled = toneSettings({ toneEnabled: true, strength: 'max', marks: 'max' })

test('内置输出风格控制按设置即时贡献聊天提示和工具，并在关闭后撤销', async t => {
  const mod = BUILTINS.find(item => item.id === 'output-style')
  assert.equal(mod.name, '输出风格控制')
  const path = mkdtempSync(join(tmpdir(), 'aurabot-output-style-'))
  t.after(() => cleanupDir(path))
  const providers = [], builders = [], settings = {}
  apply({ config: settings, prompt: fn => providers.push(fn), tool: fn => builders.push(fn),
    on() {}, dataDir: name => join(path, name), server: { get() {}, post() {} } })
  const contributions = where => ({ prompt: providers.map(provider => provider(where)).join(''), tools: builders.flatMap(builder => builder(where) || []) })
  const privateChat = { target: { type: 'private' } }
  const defaults = contributions(privateChat)
  assert.match(defaults.prompt, /去掉模型的人机味/)
  assert.deepEqual(defaults.tools.map(tool => tool.name), ['aura-tool-fish_tone', 'aura-tool-fish_judge', 'aura-tool-fish_grammar'])
  Object.assign(settings, enabled)
  for (const type of ['private', 'group']) {
    const { prompt, tools } = contributions({ target: { type } })
    assert.match(prompt, /去掉模型的人机味/)
    assert.deepEqual(tools.map(tool => tool.name), ['aura-tool-fish_tone', 'aura-tool-fish_judge', 'aura-tool-fish_grammar'])
  }
  assert.deepEqual(contributions({ chat: { kind: 'system' } }), { prompt: '', tools: [] })
  const [tone, judge, grammar] = contributions(privateChat).tools
  const text = '我因该先看看这个东西。'
  assert.equal((await tone.execute({ text })).message, rewriteDraft(text, enabled))
  assert.match((await grammar.execute({ text })).message, /因该/)
  assert.match((await judge.execute({ text })).message, /判断/)
  assert.equal((await tone.execute({ text: '梗'.repeat(maxDraftLength + 1) })).ok, false)
  settings.toneEnabled = false
  assert.equal((await tone.execute({ text })).ok, false)
  assert.deepEqual(contributions(privateChat), { prompt: '', tools: [] })
})

test('草稿润色能修正文字；逐字保留结构化消息、引文、数字、混合代码围栏和链接', () => {
  const source = ['我因该去看看。', '<message><voice>因该原样朗读</voice></message>', '「我因该」',
    '因该约在 12:00', 'https://example.org/因该', '  ````ts', '```', '我因该去看看。', '````',
    '```inline```', '> 引文因该照录', '请运行 `echo 因该`', 'plain English!!'].join('\r\n')
  const result = rewriteDraft(source, enabled)
  assert.match(result.split('\r\n')[0], /应该/)
  assert.deepEqual(result.split('\r\n').slice(1), source.split('\r\n').slice(1))
  assert.equal(rewriteDraft(source, enabled), result)
  assert.equal(rewriteDraft('……因该去看看。', enabled).startsWith('……'), true)
})

test('从新页面保存推送策略保留原配置，包括已设置的根级档位', async () => {
  let config = { outboundPolicy: { tier: 'gate' }, ext: { outboundPolicy: { tier: 'gate', sharedDailyMax: 3 } } }
  let handle
  registerOutboundPolicyRoutes({ http: { route: (_, fn) => { handle = fn }, readBody: async req => req.body },
    getConfig: () => config, setConfig: next => { config = next }, log: { info() {} } })
  assert.equal((await handle({ method: 'POST', body: { tier: 'broker', activePolicy: 'purpose' } })).ok, true)
  assert.deepEqual(config, { outboundPolicy: { tier: 'broker' }, ext: { outboundPolicy: { tier: 'broker', activePolicy: 'purpose', sharedDailyMax: 3 } } })
})
