import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { tempV2Dir } from '../helpers/v2-data.js'
import { createFakeDsh } from '../helpers/fake-dsh.js'

test('真实沙盒中翻唱状态、群聊工具、按需加载和 /sing 读取面板设置', async (t) => {
  const root = tempV2Dir(join(tmpdir(), 'aurabot-song-'))
  const prev = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = root
  const renders = []
  let menu, result
  const fake = createFakeDsh({
    brain: async ({ callTool, inputText }) => {
      if (inputText.includes('试唱')) {
        menu = await callTool('aura-tool-load_tools', { plugins: ['song'] })
        result = await callTool('aura-tool-song_cover', { song: '晴天', pitch: 2, duration_sec: 150 })
      }
      return '<message>收到啦</message>'
    },
  })
  t.after(() => {
    fake.dispose()
    if (prev === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = prev
  })
  writeFileSync(join(root, 'config.json'), JSON.stringify({
    enabled: true, modules: { song: { enabled: true } },
    song: { enabled: false, root: '', ownerOnly: true, maxVoiceSec: 120 },
    ext: { song: { enabled: true, root, ownerOnly: false, maxVoiceSec: 300, registerCommands: true } },
    owners: [{ platform: 'sandbox', userId: '10001' }],
    inboundAccess: { groups: [{ platform: 'sandbox', id: 'sandbox-1' }] },
    chat: { maxInputWaitSec: 1 }, voice: { enabled: false },
  }))
  const app = (await import('../../packages/app/index.ts')).apply(fake.ctx)
  await app.ready
  const off = app.modules.services.provide('song-renderer', {
    async render(input, { signal }) {
      assert.equal(signal.aborted, false)
      renders.push(input)
      return { file: resolve('data/assets/service-probe.wav'), pitch: input.pitch || 0, voice: 'mock' }
    },
  }, 'mock')
  t.after(() => off())
  async function until(read) {
    for (let i = 0; i < 160; i++) {
      const value = await read()
      if (value) return value
      await delay(100)
    }
    assert.fail(JSON.stringify({ menu, result, renders, logs: fake.logs.slice(-6) }).slice(-1600))
  }
  const endpoint = await until(async () => {
    const state = (await fake.call('/sandbox/status')).json()
    return state.connected && state.url
  })
  const status = (await fake.call('/song/status')).json()
  assert.ok(status.enabled && status.ready && status.root === root, JSON.stringify(status).slice(0, 550))
  const tools = (await fake.call('/modules/tools?platform=sandbox&botId=sandbox-bot&as=owner&kind=group&groupId=sandbox-1')).json()
  assert.ok(tools.list?.some(t => t.name === 'aura-tool-song_cover'), JSON.stringify(tools).slice(0, 440))
  const send = async (text) => {
    const res = await fetch(endpoint + '/_sandbox/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'private', userId: '10001', userName: '测试', text }),
    })
    assert.ok(res.ok)
  }
  const voices = async () => (await (await fetch(endpoint + '/_sandbox/state')).json())
    .messages.filter(m => m.direction === 'out' && /<(?:audio|voice)\b/.test(m.content))
  await send('试唱晴天')
  await until(async () => (await voices()).length === 1)
  assert.equal(menu.loaded, 1)
  assert.equal(result.ok, true)
  assert.equal(renders[0].pitch, 2)
  assert.equal(renders[0].clip.durationSec, 150)
  await send('/sing 红日 -1')
  await until(async () => (await voices()).length === 2)
  assert.equal(renders[1].song, '红日')
  assert.equal(renders[1].pitch, -1)
})
