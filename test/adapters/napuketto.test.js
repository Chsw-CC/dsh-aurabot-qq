import test from 'node:test'
import assert from 'node:assert/strict'
import {
  NAPUKETTO_MIN_NODE,
  compareSemver,
  checkNapukettoEnv,
  buildNapukettoConfig,
  parseNapukettoStdoutLine,
  napukettoRuntimeDir,
} from '../../packages/adapters/qq/onebot-v11/src/napuketto.ts'
import { config as onebotSchema } from '../../packages/adapters/qq/onebot-v11/src/plugin.ts'
import { join } from 'node:path'

test('compareSemver 与 checkNapukettoEnv 正确校验 Node 版本、平台与按需组件', () => {
  assert.equal(compareSemver('24.24.0', NAPUKETTO_MIN_NODE) > 0, true)
  assert.equal(compareSemver('24.11.0', NAPUKETTO_MIN_NODE), 0)
  assert.equal(compareSemver('24.8.0', NAPUKETTO_MIN_NODE) < 0, true)

  const lowNode = checkNapukettoEnv({
    dataRoot: '/tmp/nap-test',
    nodeVersion: '24.8.0',
    platform: 'win32',
    arch: 'x64',
    exists: () => false,
  })
  assert.equal(lowNode.ok, false)
  assert.equal(lowNode.readyToScan, false)

  const unsupportedOs = checkNapukettoEnv({
    dataRoot: '/tmp/nap-test',
    nodeVersion: '24.24.0',
    platform: 'darwin',
    arch: 'arm64',
    exists: () => false,
  })
  assert.equal(unsupportedOs.ok, false)

  const okNotInstalled = checkNapukettoEnv({
    dataRoot: '/tmp/nap-test',
    nodeVersion: '24.24.0',
    platform: 'win32',
    arch: 'x64',
    electron: true,
    exists: () => false,
  })
  assert.equal(okNotInstalled.ok, true)
  assert.equal(okNotInstalled.runtimeInstalled, false)
  assert.equal(okNotInstalled.readyToScan, false)
  assert.equal(
    okNotInstalled.checks.some((item) => item.id === 'electron' && item.ok),
    true,
  )

  const runtimeDir = napukettoRuntimeDir('/tmp/nap-test')
  const installedFiles = new Set([
    join(runtimeDir, 'node_modules', '@napuketto', 'loader', 'package.json'),
    join(runtimeDir, 'node_modules', '@napuketto', 'kernel', 'package.json'),
    join(runtimeDir, 'node_modules', '@napuketto', 'adapter', 'package.json'),
    join(runtimeDir, 'node_modules', '@napuketto', 'network', 'package.json'),
  ])
  const ready = checkNapukettoEnv({
    dataRoot: '/tmp/nap-test',
    nodeVersion: '24.24.0',
    platform: 'win32',
    arch: 'x64',
    exists: (file) => installedFiles.has(file),
  })
  assert.equal(ready.ok, true)
  assert.equal(ready.runtimeInstalled, true)
  assert.equal(ready.readyToScan, true)
})

test('buildNapukettoConfig 生成标准 OneBot 11 正向 WS 账号段', () => {
  const doc = buildNapukettoConfig('123456789', 39100, 'secret-tok')
  assert.equal(doc.accounts.length, 1)
  assert.equal(doc.accounts[0].qq, '123456789')
  assert.equal(doc.accounts[0].onebot11.wsServers[0].host, '127.0.0.1')
  assert.equal(doc.accounts[0].onebot11.wsServers[0].port, 39100)
  assert.equal(doc.accounts[0].onebot11.wsServers[0].token, 'secret-tok')
})

test('parseNapukettoStdoutLine 解析 NAPUTO_QR 与 IPC JSON 状态行', () => {
  const qr = parseNapukettoStdoutLine(
    'NAPUTO_QR {"pngBase64":"AAAA","qrcodeUrl":"https://qr.example/1"}',
  )
  assert.deepEqual(qr, { kind: 'qr', pngBase64: 'AAAA', qrcodeUrl: 'https://qr.example/1' })

  const waiting = parseNapukettoStdoutLine(
    JSON.stringify({
      v: 1,
      type: 'login',
      payload: {
        state: 'waiting_scan',
        qr: { pngBase64: 'BBBB', qrcodeUrl: 'https://qr.example/2' },
      },
    }),
  )
  assert.equal(waiting?.kind, 'login')
  assert.equal(waiting?.kind === 'login' && waiting.state, 'waiting_scan')
  assert.equal(waiting?.kind === 'login' && waiting.pngBase64, 'BBBB')

  const loggedIn = parseNapukettoStdoutLine(
    JSON.stringify({
      v: 1,
      type: 'login',
      payload: { state: 'logged_in', selfInfo: { uin: '888888', uid: 'u_1', nick: '测试鲸' } },
    }),
  )
  assert.equal(loggedIn?.kind === 'login' && loggedIn.state, 'logged_in')
  assert.equal(loggedIn?.kind === 'login' && loggedIn.uin, '888888')
  assert.equal(loggedIn?.kind === 'login' && loggedIn.nick, '测试鲸')

  const failed = parseNapukettoStdoutLine(
    JSON.stringify({
      v: 1,
      type: 'status',
      payload: { phase: 'failed', error: { code: 'E', message: 'boom' } },
    }),
  )
  assert.equal(failed?.kind === 'status' && failed.phase, 'failed')
  assert.equal(failed?.kind === 'status' && failed.errorMessage, 'boom')
})

test('adapter-onebot 默认仍保持 external 外置模式并保留原有字段', () => {
  const props = onebotSchema.dict
  assert.equal(props.connectionMode.meta.default, 'external')
  assert.equal(props.wsUrl.meta.default, 'ws://127.0.0.1:3001')
})
