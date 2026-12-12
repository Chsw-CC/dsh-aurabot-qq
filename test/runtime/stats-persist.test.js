import { tempV2Dir } from '../helpers/v2-data.js'

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanupDir } from '../helpers/cleanup.js'

const dir = tempV2Dir(join(tmpdir(), 'aurabot-stats-'))
process.env.AURABOT_DATA_DIR = dir

const { createHub } = await import('../helpers/hub.js')

const today = () => new Date().toDateString()
const STATS = join(dir, 'bots', 'qq-adapter-onebot', 'stats.json')
mkdirSync(join(dir, 'bots', 'qq-adapter-onebot'), { recursive: true })

function makeHub() {
  const hub = createHub({
    dsh: { sessions: async () => [], on: () => () => {}, off: () => {}, emit: () => {} },
    onebot: { call: async () => ({}), state: 'connected' },
    getConfig: () => ({
      owners: [{ platform: 'qq', userId: '10001' }],
      enabled: true,
      allow: { private: ['10001'], groups: [] },
      group: {},
      stickers: { enabled: false },
      voice: { enabled: false },
      chat: {},
    }),
    log: { info() {}, warn() {}, debug() {}, error() {} },
  })
  return hub
}

test('同一天重启后今日统计继续累计', () => {
  writeFileSync(
    STATS,
    JSON.stringify({ received: 7, sent: 5, voice: 2, stickers: 1, errors: 0, day: today() }),
  )
  const hub = makeHub()
  assert.deepEqual(hub.stats(), {
    received: 7,
    sent: 5,
    voice: 2,
    stickers: 1,
    images: 0,
    videos: 0,
    errors: 0,
    day: today(),
  })
  hub.dispose()
})

test('跨天的旧统计会被重置', () => {
  writeFileSync(
    STATS,
    JSON.stringify({
      received: 9,
      sent: 9,
      voice: 9,
      stickers: 9,
      errors: 9,
      day: 'Thu Jan 01 1970',
    }),
  )
  const hub = makeHub()
  assert.deepEqual(hub.stats(), {
    received: 0,
    sent: 0,
    voice: 0,
    stickers: 0,
    images: 0,
    videos: 0,
    errors: 0,
    day: today(),
  })
  hub.dispose()
})

test('统计文件损坏或非法值不影响启动', () => {
  writeFileSync(STATS, '{ 这不是 JSON')
  const broken = makeHub()
  assert.equal(broken.stats().received, 0)
  broken.dispose()
  writeFileSync(STATS, JSON.stringify({ received: -3, sent: 'x', day: today() }))
  const bad = makeHub()
  assert.deepEqual(bad.stats(), {
    received: 0,
    sent: 0,
    voice: 0,
    stickers: 0,
    images: 0,
    videos: 0,
    errors: 0,
    day: today(),
  })
  bad.dispose()
})

test('计数变化后卸载会把最新值落盘（下次启动继续累计）', () => {
  writeFileSync(
    STATS,
    JSON.stringify({ received: 4, sent: 0, voice: 0, stickers: 0, errors: 0, day: today() }),
  )
  const hub = makeHub()
  assert.equal(hub.stats().received, 4)
  hub.dispose()
  const saved = JSON.parse(readFileSync(STATS, 'utf8'))
  assert.equal(saved.day, today())
  assert.equal(saved.received, 4)
  const again = makeHub()
  assert.equal(again.stats().received, 4, '重启后继续累计')
  again.dispose()
})

test.after(() => cleanupDir(dir))
