import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { normalize, DEFAULTS } from '../../src/core/config/index.ts'
import { edgeInstalled, installEdge } from '../../packages/modules/voice/tts/index.ts'

test('新安装与旧空路径显示同一个可读取的大肥鱼参考音频', () => {
  const reference = DEFAULTS.voice.voxcpm.referenceAudio
  assert.ok(isAbsolute(reference) && existsSync(reference))
  assert.equal(
    normalize({ voice: { voxcpm: { referenceAudio: '' } } }).voice.voxcpm.referenceAudio,
    reference,
  )
  assert.equal(
    normalize({ voice: { voxcpm: { referenceAudio: 'custom.wav' } } }).voice.voxcpm.referenceAudio,
    'custom.wav',
  )
})

test('已有宿主 edge_tts 时跳过安装', async () => {
  const python = {
    detect: ({ userSite }) =>
      userSite ? { path: 'host-python', modules: { edge_tts: true } } : null,
    prepare: () => assert.fail('不应创建虚拟环境'),
  }
  assert.equal(edgeInstalled(python), true)
  assert.equal((await installEdge(null, python)).ok, true)
})
