// 面板的通知开关只改通知设置：以前只把 { notice } 交给 setConfig，保存时只和默认值合并，整份配置被重置。
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeDsh } from '../../helpers/fake-dsh.js'
import { tempV2Dir } from '../../helpers/v2-data.js'
import { writeSettings } from '../../../src/core/config/state/files.ts'
import { normalizeWorkspace } from '../../../src/chat/reply/notices/relay.ts'

const OWNER = '10000001'
let fake
let api
let dataDir
const previousData = process.env.AURABOT_DATA_DIR
const previousWorkspace = process.env.AURABOT_WORKSPACE
before(async () => {
  dataDir = tempV2Dir(join(tmpdir(), 'aurabot-notice-'))
  process.env.AURABOT_DATA_DIR = dataDir
  process.env.AURABOT_WORKSPACE = join(dataDir, 'ws')
  mkdirSync(join(dataDir, 'ws'), { recursive: true })
  writeSettings({
    enabled: true,
    setupDone: true,
    owners: [{ platform: 'qq', userId: String(OWNER) }],
    allow: { private: [OWNER], groups: ['555'] },
    ext: { 'adapter-onebot': { httpUrl: 'http://127.0.0.1:9', wsUrl: 'ws://127.0.0.1:9' } },
  }, {})
  fake = createFakeDsh({ brain: async () => '嗯' })
  const host = await import('../../../packages/app/index.ts')
  api = host.apply(fake.ctx)
  await api.ready
})

after(() => {
  fake?.dispose()
  if (previousData === undefined) delete process.env.AURABOT_DATA_DIR
  else process.env.AURABOT_DATA_DIR = previousData
  if (previousWorkspace === undefined) delete process.env.AURABOT_WORKSPACE
  else process.env.AURABOT_WORKSPACE = previousWorkspace
})

const saved = () => JSON.parse(readFileSync(join(dataDir, 'config', 'global.json'), 'utf8'))

test('通知开关只改通知设置，其他配置保持原样', async () => {
  const r = await fake.call('/notice/toggle', { kind: 'approval', value: false })
  assert.equal(r.json().ok, true, r.raw())
  for (const cfg of [saved(), api.getConfig()]) {
    assert.equal(cfg.notice.approval, false)
    assert.equal(cfg.owners[0].userId, OWNER)
    assert.equal(cfg.setupDone, true)
    assert.deepEqual(cfg.allow, { ...cfg.allow, private: [OWNER], groups: ['555'] })
  }
})

test('按工作区的通知开关同样不动其他配置', async () => {
  const workspace = join(dataDir, 'ws')
  const previousApproval = api.getConfig().notice.approval
  const r = await fake.call('/notice/toggle', { kind: 'question', value: false, workspace })
  assert.equal(r.json().ok, true, r.raw())
  for (const cfg of [saved(), api.getConfig()]) {
    assert.equal(cfg.owners[0].userId, OWNER)
    assert.equal(cfg.notice.approval, previousApproval)
    assert.equal(cfg.notice.workspaces[normalizeWorkspace(workspace)].question, false)
  }
})
