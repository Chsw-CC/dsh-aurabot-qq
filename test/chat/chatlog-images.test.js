import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHub } from '../helpers/hub.js'
import { normalize } from '../../src/core/config/index.ts'
import { testDatabase } from '../helpers/database.js'
import { cleanupDir } from '../helpers/cleanup.js'

async function setup(t) {
  const database = await testDatabase(t)
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-chatlog-images-'))
  const old = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  const cfg = normalize({
    enabled: true,
    workspaceDir: dir,
    voice: { enabled: false },
    stickers: { enabled: false },
  })
  const hub = createHub({
    dsh: {},
    services: (name) => (name === 'database' ? database : undefined),
    stickers: {
      match: () => null,
      segmentFor: () => null,
      pickForReply: () => null,
      markUsed: () => {},
    },
    getConfig: () => cfg,
    log: Object.fromEntries(['info', 'warn', 'debug', 'error'].map((k) => [k, () => {}])),
    onebot: {
      async call() {
        return { status: 'ok' }
      },
    },
  })
  t.after(() => {
    hub.dispose()
    if (old === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = old
    cleanupDir(dir)
  })
  return { hub, dir }
}

const imageSeg = (url, file = 'a.jpg') => ({ type: 'image', data: { url, file } })
const URL_WITH_RKEY =
  'https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=EhQabc123&rkey=DEADBEEF'

test('图片消息落盘只留 appid/fileid，不留会过期的 rkey', async (t) => {
  const { hub, dir } = await setup(t)
  const ok = await hub.logChat('group:99#qq/adapter-onebot', '某人', '[图片]', '1001', {
    images: [imageSeg(URL_WITH_RKEY)],
    mid: '4242',
  })
  assert.equal(ok, true)
  const [row] = await hub.readChatLog(hub.chatLogDays()[0])
  assert.equal(row.mid, '4242')
  assert.deepEqual(row.images, [{ appid: '1407', fileid: 'EhQabc123', file: 'a.jpg' }])
  assert.ok(!JSON.stringify(row).includes('rkey'), '流水里不该留 rkey')
})

test('没有图片的消息不写空字段', async (t) => {
  const { hub, dir } = await setup(t)
  await hub.logChat('group:99#qq/adapter-onebot', '某人', '你好', '1001', { mid: '7' })
  const [row] = await hub.readChatLog(hub.chatLogDays()[0])
  assert.equal(row.images, undefined)
  assert.equal(row.mid, '7')
})

test('取不到 fileid 的图段丢掉，最多记 4 张', async (t) => {
  const { hub, dir } = await setup(t)
  const segs = [
    imageSeg('https://multimedia.nt.qq.com.cn/download?appid=1407&rkey=NOfileid'),
    ...[1, 2, 3, 4, 5].map((i) =>
      imageSeg(`https://multimedia.nt.qq.com.cn/download?appid=1407&fileid=F${i}`),
    ),
  ]
  await hub.logChat('group:99#qq/adapter-onebot', '某人', '[图片]', '1001', { images: segs })
  const [row] = await hub.readChatLog(hub.chatLogDays()[0])
  assert.equal(row.images.length, 4)
  assert.deepEqual(
    row.images.map((i) => i.fileid),
    ['F1', 'F2', 'F3', 'F4'],
  )
})
