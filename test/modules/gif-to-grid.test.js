import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { BUILTINS } from '../../packages/index.ts'
import { apply } from '../../packages/modules/gif-to-grid/index.ts'
import {
  computeGridLayout,
  gifBufferToGrid,
  selectMotionKeyframes,
} from '../../packages/modules/gif-to-grid/engine.ts'
import { findFfmpeg } from '../../src/core/runtime/executable.ts'

test('gif-to-grid：静止长段自动合并为 1 帧，高变化动作按时间顺序保留', () => {
  assert.ok(
    BUILTINS.some((item) => item.id === 'gif-to-grid'),
    'gif-to-grid 应注册为内置插件',
  )
  const px = 64 * 64
  const still = Buffer.alloc(30 * px, 120)
  const resStill = selectMotionKeyframes(still, {
    maxFrames: 9,
    changeThreshold: 0.06,
    framePixels: px,
  })
  assert.equal(resStill.totalFrames, 30)
  assert.deepEqual(resStill.indices, [0], '30 帧几乎静止时应只保留 1 帧代表图')

  const dynamic = Buffer.alloc(20 * px, 20)
  for (let i = 0; i < 20; i++) {
    const val = i < 5 ? 20 : i < 10 ? 110 : i < 15 ? 220 : 60
    dynamic.fill(val, i * px, (i + 1) * px)
  }
  const resDyn = selectMotionKeyframes(dynamic, {
    maxFrames: 9,
    changeThreshold: 0.06,
    framePixels: px,
  })
  assert.ok(
    resDyn.indices.length >= 4 && resDyn.indices.length <= 9,
    `应按动作变化抽帧（实际 ${resDyn.indices.length}）`,
  )
  for (let i = 1; i < resDyn.indices.length; i++) {
    assert.ok(resDyn.indices[i] > resDyn.indices[i - 1], '抽帧顺序必须严格按时间递增')
  }
  assert.deepEqual(computeGridLayout(1), { cols: 1, rows: 1 })
  assert.deepEqual(computeGridLayout(2), { cols: 2, rows: 1 })
  assert.deepEqual(computeGridLayout(4), { cols: 2, rows: 2 })
  assert.deepEqual(computeGridLayout(6), { cols: 3, rows: 2 })
  assert.deepEqual(computeGridLayout(9), { cols: 3, rows: 3 })
})

test('gif-to-grid：真实 ffmpeg 将多帧 GIF 转为 ≤1MB 静态宫格 JPEG，并注册 aura-tool-gif_to_grid', async (t) => {
  const ffmpeg = findFfmpeg()
  if (!ffmpeg) return t.skip('需要本地 ffmpeg')
  const gen = spawnSync(
    ffmpeg,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=1.2:size=160x120:rate=8',
      '-f',
      'gif',
      'pipe:1',
    ],
    { maxBuffer: 8 * 1024 * 1024 },
  )
  assert.equal(gen.status, 0, gen.stderr?.toString('utf8'))
  const gifBuf = gen.stdout
  assert.equal(gifBuf.subarray(0, 3).toString('ascii'), 'GIF')

  const grid = await gifBufferToGrid(gifBuf, {
    ffmpegPath: ffmpeg,
    maxFrames: 6,
    maxBytes: 1024 * 1024,
    changeThreshold: 0.03,
    format: 'jpeg',
  })
  assert.equal(grid.mediaType, 'image/jpeg')
  assert.ok(grid.bytes > 0 && grid.bytes <= 1024 * 1024, `输出应 ≤1MB（实际 ${grid.bytes}）`)
  assert.ok(grid.selectedIndices.length >= 2 && grid.selectedIndices.length <= 6)
  assert.equal(grid.buffer[0], 0xff)
  assert.equal(grid.buffer[1], 0xd8)

  let buildTool
  apply({
    config: {
      enabled: true,
      autoConvertInbound: true,
      maxFrames: 9,
      maxBytesKB: 950,
      changeThreshold: 0.06,
      outputFormat: 'jpeg',
      maxConcurrency: 2,
      timeoutMs: 25000,
    },
    get: (name) => (name === 'ffmpeg' ? { path: () => ffmpeg } : undefined),
    provide() {},
    on() {},
    tool: (fn) => {
      buildTool = fn
    },
    logger: { info() {}, warn() {}, debug() {} },
  })
  const tools = buildTool({ target: { type: 'private' } })
  assert.deepEqual(
    tools.map((item) => item.name),
    ['aura-tool-gif_to_grid'],
  )
})
