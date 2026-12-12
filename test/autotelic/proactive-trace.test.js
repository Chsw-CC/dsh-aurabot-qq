import { testDatabase } from '../helpers/database.js'

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHub } from '../helpers/hub.js'
import { rowsOf } from '../helpers/chatlog.mjs'
import { normalize } from '../../src/core/config/index.ts'
import { cleanupDir } from '../helpers/cleanup.js'

async function setup(t, { enabled = true, onebotCall = null, files = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-proactive-'))
  const old = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  const calls = []
  const cfg = normalize({
    enabled,
    workspaceDir: dir,
    voice: { enabled: false },
    stickers: { enabled: false },
    ...(files ? { files } : {}),
  })
  const database = await testDatabase(t, 'sqlite', join(dir, 'database.sqlite'))
  const hub = createHub({
    services: (name) => (name === 'database' ? database : undefined),
    dsh: {},
    getConfig: () => cfg,
    log: Object.fromEntries(['info', 'warn', 'debug', 'error'].map((k) => [k, () => {}])),
    onebot: {
      async call(action, params) {
        calls.push({ action, params })
        if (onebotCall) await onebotCall(calls.length)
        return { message_id: 42 }
      },
    },
  })
  t.after(() => {
    hub.dispose()
    if (old === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = old
    cleanupDir(dir)
  })
  return { hub, calls, dir }
}

function chatlogRows(dir) {
  return rowsOf(dir)
}

test('主动发送成功：聊天流水有 bot 行（带 proactive），桥接记下原文', async (t) => {
  const s = await setup(t)
  const r = await s.hub.sendText(
    'private:10001#qq/adapter-onebot',
    '刷到个视频，挺有意思的\nhttps://b23.tv/abc',
    undefined,
    undefined,
    undefined,
    { proactive: true, proactiveCause: 'bili' },
  )
  assert.equal(r.message_id, 42)
  assert.equal(s.calls.length, 1)
  assert.deepEqual(s.hub.saidElsewhereOf('private:10001#qq/adapter-onebot'), [
    '刷到个视频，挺有意思的\nhttps://b23.tv/abc',
  ])
  const rows = chatlogRows(s.dir).filter((x) => x.who === 'bot')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].chatId, 'private:10001#qq/adapter-onebot')
  assert.equal(rows[0].proactive, 'bili')
  assert.equal(rows[0].via, undefined, '不占 via —— 那是记忆模块的平台字段')
  assert.match(rows[0].text, /刷到个视频/)
})

test('不带 proactive 的发送（聊天回合自己回复）不重复记账', async (t) => {
  const s = await setup(t)
  await s.hub.sendText('private:10001#qq/adapter-onebot', '普通回复')
  assert.deepEqual(s.hub.saidElsewhereOf('private:10001#qq/adapter-onebot'), [])
  assert.equal(chatlogRows(s.dir).filter((x) => x.who === 'bot').length, 0)
})

test('总开关关闭：同样不记', async (t) => {
  const s = await setup(t, { enabled: false })
  await s.hub.sendText(
    'private:10001#qq/adapter-onebot',
    '发不出去的话',
    undefined,
    undefined,
    undefined,
    { proactive: true, proactiveCause: 'bili' },
  )
  assert.equal(s.calls.length, 0)
  assert.deepEqual(s.hub.saidElsewhereOf('private:10001#qq/adapter-onebot'), [])
})

test('发送失败：不记（失败的话不能算说过）', async (t) => {
  const s = await setup(t, {
    onebotCall: async () => {
      throw new Error('网关 500')
    },
  })
  const r = await s.hub.sendText(
    'private:10001#qq/adapter-onebot',
    '发失败的话',
    undefined,
    undefined,
    undefined,
    { proactive: true, proactiveCause: 'bili' },
  )
  assert.equal(r, null)
  assert.deepEqual(s.hub.saidElsewhereOf('private:10001#qq/adapter-onebot'), [])
  assert.equal(chatlogRows(s.dir).filter((x) => x.who === 'bot').length, 0)
})

test('群分享：发到群成功后群会话也有留痕，proactiveCause 能区分来源', async (t) => {
  const s = await setup(t)
  await s.hub.sendText(
    'group:644343678#qq/adapter-onebot',
    '这条挺有意思，分享给你们',
    undefined,
    undefined,
    undefined,
    { proactive: true, proactiveCause: 'bili-groupshare' },
  )
  assert.equal(s.calls[0].action, 'send_group_msg')
  assert.deepEqual(s.hub.saidElsewhereOf('group:644343678#qq/adapter-onebot'), [
    '这条挺有意思，分享给你们',
  ])
  const rows = chatlogRows(s.dir).filter((x) => x.who === 'bot')
  assert.equal(rows[0].chatId, 'group:644343678#qq/adapter-onebot')
  assert.equal(rows[0].proactive, 'bili-groupshare')
})

test('主动发图：留痕记成 [图片]（路径直发）', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-proactive-img-'))
  const png = join(dir, 'shot.png')
  writeFileSync(png, 'not-a-real-png')
  t.after(() => cleanupDir(dir))
  const s = await setup(t, { files: { imageByPath: true } })
  const r = await s.hub.sendImage('private:10001#qq/adapter-onebot', png, undefined, undefined, {
    proactive: true,
    proactiveCause: 'bili',
  })
  assert.equal(r.message_id, 42)
  assert.deepEqual(s.hub.saidElsewhereOf('private:10001#qq/adapter-onebot'), ['[图片]'])
})

test('桥接只留最近 5 条（和 noteSaid / deliver 一致的窗口）', async (t) => {
  const s = await setup(t)
  for (let i = 1; i <= 7; i++) {
    await s.hub.sendText(
      'private:10001#qq/adapter-onebot',
      `第 ${i} 条`,
      undefined,
      undefined,
      undefined,
      { proactive: true, proactiveCause: 'bili' },
    )
  }
  assert.deepEqual(s.hub.saidElsewhereOf('private:10001#qq/adapter-onebot'), [
    '第 3 条',
    '第 4 条',
    '第 5 条',
    '第 6 条',
    '第 7 条',
  ])
})

test('重启后从聊天流水回捞：换一个 hub 实例也认得上一条主动发言，且只补一次', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-proactive-restart-'))
  const old = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  let second
  t.after(() => second?.dispose())
  t.after(() => {
    if (old === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = old
    cleanupDir(dir)
  })
  const cfg = normalize({
    enabled: true,
    workspaceDir: dir,
    voice: { enabled: false },
    stickers: { enabled: false },
  })
  const database = await testDatabase(t, 'sqlite', join(dir, 'database.sqlite'))
  const mk = () =>
    createHub({
      services: (name) => (name === 'database' ? database : undefined),
      dsh: {},
      getConfig: () => cfg,
      log: Object.fromEntries(['info', 'warn', 'debug', 'error'].map((k) => [k, () => {}])),
      onebot: {
        async call() {
          return { message_id: 7 }
        },
      },
    })
  const first = mk()
  await first.sendText(
    'private:10001#qq/adapter-onebot',
    '刚才分享的视频',
    undefined,
    undefined,
    undefined,
    { proactive: true, proactiveCause: 'bili' },
  )
  first.dispose()
  second = mk()
  assert.deepEqual(
    second.saidElsewhereOf('private:10001#qq/adapter-onebot'),
    [],
    '新进程内存里本来是空的',
  )
  assert.deepEqual(
    second.proactiveHistoryOf('private:10001#qq/adapter-onebot'),
    ['刚才分享的视频'],
    '能从流水回捞',
  )
  assert.deepEqual(
    second.proactiveHistoryOf('private:10001#qq/adapter-onebot'),
    [],
    '同一批只补一次',
  )
})
