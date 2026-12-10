import test from 'node:test'
import assert from 'node:assert/strict'
import {
  NAPUKETTO_MIN_NODE,
  compareSemver,
  checkNapukettoEnv,
  buildNapukettoConfig,
  parseNapukettoStdoutLine,
  napukettoRuntimeDir,
  ensureNapukettoSandboxEnv,
  ensureLifecycleWrapper,
  napukettoScanSessions,
} from '../../packages/adapters/qq/onebot-v11/src/napuketto.ts'
import { config as onebotSchema } from '../../packages/adapters/qq/onebot-v11/src/plugin.ts'
import { join, resolve } from 'node:path'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'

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

  const winElectronOldNode = checkNapukettoEnv({
    dataRoot: '/tmp/nap-test',
    nodeVersion: '22.0.0',
    platform: 'win32',
    arch: 'x64',
    electron: true,
    exists: () => false,
  })
  assert.equal(winElectronOldNode.ok, true)

  const linuxX64 = checkNapukettoEnv({
    dataRoot: '/tmp/nap-test',
    nodeVersion: '24.24.0',
    platform: 'linux',
    arch: 'x64',
    exists: () => false,
  })
  assert.equal(linuxX64.ok, true)

  const linuxArm64NoStub = checkNapukettoEnv({
    dataRoot: '/tmp/nap-test',
    nodeVersion: '24.24.0',
    platform: 'linux',
    arch: 'arm64',
    linuxStubPath: '',
    exists: () => false,
  })
  assert.equal(linuxArm64NoStub.ok, false)

  const linuxArm64WithStub = checkNapukettoEnv({
    dataRoot: '/tmp/nap-test',
    nodeVersion: '24.24.0',
    platform: 'linux',
    arch: 'arm64',
    linuxStubPath: '/opt/libnapuketto_stub.so',
    exists: () => false,
  })
  assert.equal(linuxArm64WithStub.ok, true)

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

  const ipcQr = parseNapukettoStdoutLine(
    JSON.stringify({
      v: 1,
      type: 'qr',
      payload: { pngBase64: 'CCCC', qrcodeUrl: 'https://qr.example/ipc' },
    }),
  )
  assert.deepEqual(ipcQr, { kind: 'qr', pngBase64: 'CCCC', qrcodeUrl: 'https://qr.example/ipc' })

  const ipcLog = parseNapukettoStdoutLine(
    JSON.stringify({
      v: 1,
      type: 'log',
      payload: { level: 'error', message: 'stub load failed' },
    }),
  )
  assert.deepEqual(ipcLog, { kind: 'log', level: 'error', message: 'stub load failed' })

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

test('ensureNapukettoSandboxEnv 将 HOME/APPDATA/LOCALAPPDATA 完全隔离到数据目录', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-nap-sandbox-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const acctA = join(dir, 'accounts', 'acct-a')
  const acctB = join(dir, 'accounts', 'acct-b')
  const envA = ensureNapukettoSandboxEnv(dir, acctA)
  const envB = ensureNapukettoSandboxEnv(dir, acctB)
  assert.equal(envA.NAPUKETTO_SANDBOX_ROOT, resolve(dir))
  assert.equal(envB.NAPUKETTO_SANDBOX_ROOT, resolve(dir))
  assert.equal(envA.HOME.startsWith(resolve(acctA)), true)
  assert.equal(envB.HOME.startsWith(resolve(acctB)), true)
  assert.notEqual(envA.HOME, envB.HOME)
  assert.equal(envA.USERPROFILE, envA.HOME)
  assert.equal(envA.APPDATA.startsWith(envA.HOME), true)
  assert.equal(envA.LOCALAPPDATA.startsWith(envA.HOME), true)
  assert.equal(existsSync(envA.APPDATA), true)
  assert.equal(existsSync(envA.LOCALAPPDATA), true)
})

test('napukettoScanSessions 同一向导重复 start 复用原会话，仅 force=true 时重建', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-nap-reuse-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const pkg of ['loader', 'kernel', 'adapter', 'network']) {
    const pkgDir = join(dir, 'runtime', 'node_modules', '@napuketto', pkg)
    mkdirSync(pkgDir, { recursive: true })
    writeFileSync(join(pkgDir, 'package.json'), '{"name":"@napuketto/' + pkg + '"}', 'utf8')
  }
  const scans = napukettoScanSessions(dir)
  t.after(() => scans.dispose())
  const wizard = '0123456789abcdef0123456789abcdef'
  const first = scans.start(wizard, async () => ({ ok: true }))
  const reused = scans.start(wizard, async () => ({ ok: true }))
  assert.equal(reused, first)
  const forced = scans.start(wizard, async () => ({ ok: true }), true)
  assert.notEqual(forced, first)
})

test('ensureLifecycleWrapper 在父进程管道关闭时自动退出，防止孤儿进程残留', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-nap-life-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const wrapper = ensureLifecycleWrapper(dir)
  const dummyHost = join(dir, 'dummy-host.cjs')
  writeFileSync(dummyHost, 'setInterval(() => {}, 10000); process.stdout.write("READY\\n")', 'utf8')
  const child = spawn(process.execPath, [wrapper], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...process.env,
      AURABOT_PARENT_PID: String(process.pid),
      AURABOT_NAPUKETTO_SELF_HOST: dummyHost,
    },
  })
  await new Promise((resolveReady, rejectReady) => {
    child.stdout.once('data', (chunk) => {
      if (String(chunk).includes('READY')) resolveReady()
    })
    child.once('error', rejectReady)
    child.once('exit', (code) => rejectReady(new Error('exited early: ' + code)))
  })
  const exitPromise = new Promise((resolveExit) => {
    child.once('exit', (code) => resolveExit(code))
  })
  child.stdin.end()
  const code = await Promise.race([
    exitPromise,
    new Promise((_, rej) =>
      setTimeout(() => rej(new Error('child did not exit on stdin close')), 3000),
    ),
  ])
  assert.equal(code, 0)
})
