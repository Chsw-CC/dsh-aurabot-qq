import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import net from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import QRCode from 'qrcode'
import { dataDir } from '../../../../../src/core/store/index.ts'

export const NAPUKETTO_MIN_NODE = '24.11.0'

export const NAPUKETTO_PACKAGES = [
  '@napuketto/loader@0.21.0',
  '@napuketto/kernel@0.20.11',
  '@napuketto/adapter@0.28.1',
  '@napuketto/network@0.7.3',
  '@napuketto/media@0.7.2',
] as const

export const NAPUKETTO_QR_PREFIX = 'NAPUTO_QR '

export interface NapukettoEnvCheckItem {
  id: string
  label: string
  ok: boolean
  detail: string
  fatal: boolean
}

export interface NapukettoEnvReport {
  ok: boolean
  readyToScan: boolean
  runtimeInstalled: boolean
  platform: string
  arch: string
  nodeVersion: string
  electron: boolean
  runtimeDir: string
  checks: NapukettoEnvCheckItem[]
  message: string
}

export interface NapukettoInstallState {
  status: 'idle' | 'installing' | 'installed' | 'failed'
  stage: string
  progress: number
  logLines: string[]
  error: string
  installedAt: number
}

export interface NapukettoScanCredentials {
  selfId: string
  nickname: string
  wsUrl: string
  wsToken: string
  accountDir: string
}

export type NapukettoParsedLine =
  | { kind: 'qr'; pngBase64?: string; qrcodeUrl?: string }
  | {
      kind: 'login'
      state: 'idle' | 'waiting_scan' | 'scanned' | 'logged_in' | 'failed'
      pngBase64?: string
      qrcodeUrl?: string
      uin?: string
      nick?: string
      message?: string
    }
  | {
      kind: 'status'
      phase: string
      uin?: string
      nick?: string
      message?: string
      errorMessage?: string
    }
  | {
      kind: 'log'
      level: string
      message: string
    }

export function compareSemver(a: string, b: string): number {
  const parse = (value: string) =>
    String(value || '')
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .slice(0, 3)
      .map((part) => Number.parseInt(part, 10) || 0)
  const pa = parse(a)
  const pb = parse(b)
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1
  }
  return 0
}

export function napukettoRootDir(baseDir?: string): string {
  return baseDir ? resolve(baseDir) : dataDir('napuketto')
}

export function napukettoRuntimeDir(baseDir?: string): string {
  return join(napukettoRootDir(baseDir), 'runtime')
}

export function napukettoAccountsDir(baseDir?: string): string {
  return join(napukettoRootDir(baseDir), 'accounts')
}

export function ensureNapukettoSandboxEnv(
  dataRoot: string,
  accountDir?: string,
): Record<string, string> {
  const sandboxRoot = resolve(dataRoot)
  const homeBase = accountDir ? resolve(accountDir) : sandboxRoot
  const home = join(homeBase, 'home')
  const roaming = join(home, 'AppData', 'Roaming')
  const local = join(home, 'AppData', 'Local')
  mkdirSync(roaming, { recursive: true })
  mkdirSync(local, { recursive: true })
  return {
    HOME: home,
    USERPROFILE: home,
    APPDATA: roaming,
    LOCALAPPDATA: local,
    NAPUKETTO_SANDBOX_ROOT: sandboxRoot,
  }
}

export function ensureLifecycleWrapper(runtimeDir: string): string {
  mkdirSync(runtimeDir, { recursive: true })
  const wrapperPath = join(runtimeDir, 'aurabot-host-entry.cjs')
  const code = [
    'const parentPid = Number(process.env.AURABOT_PARENT_PID || 0)',
    'const realEntry = process.env.AURABOT_NAPUKETTO_SELF_HOST',
    'const exitNow = () => process.exit(0)',
    'if (parentPid > 0) {',
    '  const timer = setInterval(() => {',
    '    try {',
    '      process.kill(parentPid, 0)',
    '    } catch {',
    '      exitNow()',
    '    }',
    '  }, 1500)',
    '  timer.unref()',
    '}',
    'if (process.stdin) {',
    "  process.stdin.once('close', exitNow)",
    "  if (process.env.NAPUKETTO_IPC !== '1') {",
    "    process.stdin.once('end', exitNow)",
    '    process.stdin.resume()',
    '  }',
    '}',
    "if (!realEntry) throw new Error('missing AURABOT_NAPUKETTO_SELF_HOST')",
    'require(realEntry)',
    '',
  ].join('\n')
  writeFileSync(wrapperPath, code, 'utf8')
  return wrapperPath
}

export function isNapukettoRuntimeInstalled(baseDir?: string): boolean {
  const runtimeDir = napukettoRuntimeDir(baseDir)
  const required = [
    join(runtimeDir, 'node_modules', '@napuketto', 'loader', 'package.json'),
    join(runtimeDir, 'node_modules', '@napuketto', 'kernel', 'package.json'),
    join(runtimeDir, 'node_modules', '@napuketto', 'adapter', 'package.json'),
    join(runtimeDir, 'node_modules', '@napuketto', 'network', 'package.json'),
  ]
  return required.every((file) => existsSync(file))
}

function hasLinuxGnutls(exists: (file: string) => boolean = existsSync): boolean {
  const candidates = [
    '/usr/lib/x86_64-linux-gnu/libgnutls.so.30',
    '/usr/lib/aarch64-linux-gnu/libgnutls.so.30',
    '/usr/lib64/libgnutls.so.30',
    '/usr/lib/libgnutls.so.30',
    '/lib/x86_64-linux-gnu/libgnutls.so.30',
    '/lib/aarch64-linux-gnu/libgnutls.so.30',
  ]
  return candidates.some((file) => exists(file))
}

function hasCachedQqNt(baseDir?: string, exists: (file: string) => boolean = existsSync): boolean {
  return exists(join(napukettoRootDir(baseDir), 'qq-files'))
}

export function checkNapukettoEnv(opts?: {
  dataRoot?: string
  nodeVersion?: string
  platform?: string
  arch?: string
  electron?: boolean
  linuxStubPath?: string
  exists?: (file: string) => boolean
}): NapukettoEnvReport {
  const platform = opts?.platform ?? process.platform
  const arch = opts?.arch ?? process.arch
  const nodeVersion = opts?.nodeVersion ?? process.versions.node
  const electron =
    opts?.electron ?? Boolean((process.versions as Record<string, string | undefined>).electron)
  const linuxStubPath = opts?.linuxStubPath ?? process.env.NAPUKETTO_LINUX_STUB ?? ''
  const exists = opts?.exists ?? existsSync
  const runtimeDir = napukettoRuntimeDir(opts?.dataRoot)
  const runtimeInstalled = opts?.exists
    ? [
        join(runtimeDir, 'node_modules', '@napuketto', 'loader', 'package.json'),
        join(runtimeDir, 'node_modules', '@napuketto', 'kernel', 'package.json'),
        join(runtimeDir, 'node_modules', '@napuketto', 'adapter', 'package.json'),
        join(runtimeDir, 'node_modules', '@napuketto', 'network', 'package.json'),
      ].every((file) => exists(file))
    : isNapukettoRuntimeInstalled(opts?.dataRoot)

  const checks: NapukettoEnvCheckItem[] = []
  const winElectronSelfNode = platform === 'win32' && electron
  const nodeOk = winElectronSelfNode || compareSemver(nodeVersion, NAPUKETTO_MIN_NODE) >= 0
  checks.push({
    id: 'node',
    label: `Node.js >= ${NAPUKETTO_MIN_NODE}`,
    ok: nodeOk,
    detail: winElectronSelfNode
      ? `桌面端 Electron 环境下 Napuketto 会按需自拉独立官方 Node 运行时（宿主 v${nodeVersion.replace(/^v/i, '')}）`
      : nodeOk
        ? `当前 v${nodeVersion.replace(/^v/i, '')}，满足要求`
        : `当前 v${nodeVersion.replace(/^v/i, '')}，需要 >= v${NAPUKETTO_MIN_NODE}（或使用外置 OneBot V11）`,
    fatal: true,
  })

  const builtInPlatform =
    (platform === 'win32' && arch === 'x64') || (platform === 'linux' && arch === 'x64')
  const customArm64Linux = platform === 'linux' && arch === 'arm64' && Boolean(linuxStubPath.trim())
  const supportedPlatform = builtInPlatform || customArm64Linux
  checks.push({
    id: 'platform',
    label: '系统与架构支持',
    ok: supportedPlatform,
    detail: builtInPlatform
      ? `${platform}/${arch} 已内置预编译 stub，支持自动拉取 QQ NT 运行文件`
      : customArm64Linux
        ? 'linux/arm64 已配置 NAPUKETTO_LINUX_STUB'
        : platform === 'linux' && arch === 'arm64'
          ? 'linux/arm64 需通过 NAPUKETTO_LINUX_STUB 提供原生 stub，或改用外置 OneBot V11'
          : `${platform}/${arch} 暂未由上游 @napuketto/loader 提供原生 stub（当前内置支持 win32/x64、linux/x64；macOS 等请改用外置 OneBot V11）`,
    fatal: true,
  })

  if (platform === 'linux') {
    const gnutlsOk = hasLinuxGnutls(exists)
    checks.push({
      id: 'gnutls',
      label: 'Linux libgnutls.so.30',
      ok: gnutlsOk,
      detail: gnutlsOk
        ? '已检测到系统 libgnutls.so.30'
        : '未检测到 libgnutls.so.30，可能需要先安装 libgnutls30',
      fatal: false,
    })
  }

  if (electron) {
    checks.push({
      id: 'electron',
      label: '桌面端 Electron 运行时',
      ok: true,
      detail:
        'Napuketto 会按需自动拉取独立 Node 运行时与 QQ NT 运行文件，兼容性良好（主要占用约 300–400MB 磁盘空间，内存占用较小）',
      fatal: false,
    })
  }

  const qqOk = hasCachedQqNt(opts?.dataRoot, exists)
  checks.push({
    id: 'qqnt',
    label: 'QQ NT 运行文件',
    ok: qqOk,
    detail: qqOk
      ? '已检测到数据目录内缓存的兼容 QQ NT 运行文件'
      : '首次扫码时会自动下载并提取 QQ NT 运行文件（约 300MB 磁盘缓存，内存占用较小）',
    fatal: false,
  })

  checks.push({
    id: 'runtime',
    label: 'Napuketto 按需运行组件',
    ok: runtimeInstalled,
    detail: runtimeInstalled ? '已安装至数据目录' : '尚未安装，点击下方按钮按需安装到数据目录',
    fatal: false,
  })

  const fatalFailed = checks.find((item) => item.fatal && !item.ok)
  const ok = !fatalFailed
  const readyToScan = ok && runtimeInstalled
  const message = fatalFailed
    ? fatalFailed.detail
    : runtimeInstalled
      ? '环境检查通过，可以直接扫码登录'
      : '环境检查通过，请先按需安装 Napuketto 运行组件'
  return {
    ok,
    readyToScan,
    runtimeInstalled,
    platform,
    arch,
    nodeVersion,
    electron,
    runtimeDir,
    checks,
    message,
  }
}

export function buildNapukettoConfig(uin: string, port: number, token: string) {
  return {
    accounts: [
      {
        qq: String(uin),
        onebot11: {
          token,
          wsServers: [
            {
              enabled: true,
              host: '127.0.0.1',
              port,
              token,
            },
          ],
        },
      },
    ],
  }
}

export function parseNapukettoStdoutLine(rawLine: string): NapukettoParsedLine | null {
  const line = String(rawLine || '').trim()
  if (!line) return null
  if (line.startsWith(NAPUKETTO_QR_PREFIX)) {
    try {
      const data = JSON.parse(line.slice(NAPUKETTO_QR_PREFIX.length))
      if (data && typeof data === 'object') {
        return {
          kind: 'qr',
          pngBase64: typeof data.pngBase64 === 'string' ? data.pngBase64 : undefined,
          qrcodeUrl: typeof data.qrcodeUrl === 'string' ? data.qrcodeUrl : undefined,
        }
      }
    } catch {}
    return null
  }
  if (!line.startsWith('{')) return null
  try {
    const msg = JSON.parse(line)
    if (!msg || typeof msg !== 'object') return null
    if (msg.type === 'qr' && msg.payload && typeof msg.payload === 'object') {
      const payload = msg.payload as Record<string, any>
      return {
        kind: 'qr',
        pngBase64: typeof payload.pngBase64 === 'string' ? payload.pngBase64 : undefined,
        qrcodeUrl: typeof payload.qrcodeUrl === 'string' ? payload.qrcodeUrl : undefined,
      }
    }
    if (msg.type === 'login' && msg.payload && typeof msg.payload === 'object') {
      const payload = msg.payload as Record<string, any>
      const state = String(payload.state || '')
      if (['idle', 'waiting_scan', 'scanned', 'logged_in', 'failed'].includes(state)) {
        return {
          kind: 'login',
          state: state as 'idle' | 'waiting_scan' | 'scanned' | 'logged_in' | 'failed',
          pngBase64: typeof payload.qr?.pngBase64 === 'string' ? payload.qr.pngBase64 : undefined,
          qrcodeUrl: typeof payload.qr?.qrcodeUrl === 'string' ? payload.qr.qrcodeUrl : undefined,
          uin: payload.selfInfo?.uin ? String(payload.selfInfo.uin) : undefined,
          nick: payload.selfInfo?.nick ? String(payload.selfInfo.nick) : undefined,
          message: typeof payload.message === 'string' ? payload.message : undefined,
        }
      }
    }
    if (msg.type === 'status' && msg.payload && typeof msg.payload === 'object') {
      const payload = msg.payload as Record<string, any>
      return {
        kind: 'status',
        phase: String(payload.phase || ''),
        uin: payload.selfInfo?.uin ? String(payload.selfInfo.uin) : undefined,
        nick: payload.selfInfo?.nick ? String(payload.selfInfo.nick) : undefined,
        message: typeof payload.message === 'string' ? payload.message : undefined,
        errorMessage:
          typeof payload.error?.message === 'string' ? payload.error.message : undefined,
      }
    }
    if (msg.type === 'log' && msg.payload && typeof msg.payload === 'object') {
      const payload = msg.payload as Record<string, any>
      if (typeof payload.message === 'string' && payload.message.trim()) {
        return {
          kind: 'log',
          level: String(payload.level || 'info'),
          message: payload.message.trim(),
        }
      }
    }
  } catch {}
  return null
}

export function allocateLocalPort(): Promise<number> {
  return new Promise((resolvePort, rejectPort) => {
    const server = net.createServer()
    server.unref()
    server.once('error', rejectPort)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      server.close(() => {
        if (port > 0) resolvePort(port)
        else rejectPort(new Error('无法分配本地监听端口'))
      })
    })
  })
}

function isLocalPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolveAvailable) => {
    const server = net.createServer()
    server.unref()
    server.once('error', () => resolveAvailable(false))
    server.listen(port, '127.0.0.1', () => {
      server.close(() => resolveAvailable(true))
    })
  })
}

function clearStopSentinels(loader: any, cfgDir: string, accountKey?: string) {
  if (accountKey && typeof loader?.removeAccountStopSentinel === 'function') {
    try {
      loader.removeAccountStopSentinel(cfgDir, accountKey)
    } catch {}
  }
  if (typeof loader?.removeStopSentinel === 'function') {
    try {
      loader.removeStopSentinel(cfgDir)
    } catch {}
  }
}

function formatScanStageMessage(stage: string): string {
  const text = String(stage || '').trim()
  if (/下载|提取|解压/.test(text)) return '正在准备环境（首次下载运行文件）...'
  return '正在准备环境...'
}

function waitForPort(port: number, timeoutMs: number, signal?: AbortSignal): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolveReady) => {
    const probe = () => {
      if (signal?.aborted) return resolveReady(false)
      if (Date.now() > deadline) return resolveReady(false)
      const socket = new net.Socket()
      let settled = false
      const done = (open: boolean) => {
        if (settled) return
        settled = true
        socket.destroy()
        if (open) resolveReady(true)
        else setTimeout(probe, 400)
      }
      socket.setTimeout(600)
      socket.once('connect', () => done(true))
      socket.once('timeout', () => done(false))
      socket.once('error', () => done(false))
      socket.connect(port, '127.0.0.1')
    }
    probe()
  })
}

async function qrPayloadToDataUrl(
  pngBase64?: string,
  qrcodeUrl?: string,
): Promise<string | undefined> {
  if (pngBase64) {
    return pngBase64.startsWith('data:') ? pngBase64 : `data:image/png;base64,${pngBase64}`
  }
  if (qrcodeUrl) {
    return QRCode.toDataURL(qrcodeUrl, { width: 240, margin: 4 })
  }
  return undefined
}

function resolveNpmCommand(): { command: string; argsPrefix: string[]; shell: boolean } {
  if (process.platform === 'win32') {
    const sibling = join(dirname(process.execPath), 'npm.cmd')
    if (existsSync(sibling)) return { command: sibling, argsPrefix: [], shell: true }
    return { command: 'npm.cmd', argsPrefix: [], shell: true }
  }
  const sibling = join(dirname(process.execPath), 'npm')
  if (existsSync(sibling)) return { command: sibling, argsPrefix: [], shell: false }
  return { command: 'npm', argsPrefix: [], shell: false }
}

export function createNapukettoInstaller(baseDir?: string) {
  const state: NapukettoInstallState = {
    status: isNapukettoRuntimeInstalled(baseDir) ? 'installed' : 'idle',
    stage: isNapukettoRuntimeInstalled(baseDir) ? '运行组件已就绪' : '尚未安装',
    progress: isNapukettoRuntimeInstalled(baseDir) ? 100 : 0,
    logLines: [],
    error: '',
    installedAt: 0,
  }
  let activeTask: Promise<NapukettoInstallState> | null = null

  function snapshot(): NapukettoInstallState {
    if (state.status !== 'installing' && isNapukettoRuntimeInstalled(baseDir)) {
      state.status = 'installed'
      state.progress = 100
      state.stage = '运行组件已就绪'
    }
    return { ...state, logLines: [...state.logLines] }
  }

  function pushLog(chunk: string) {
    const lines = chunk
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean)
    if (!lines.length) return
    state.logLines = [...state.logLines, ...lines].slice(-25)
    const last = lines[lines.length - 1]
    if (/reify|added|packages/i.test(last)) state.progress = Math.max(state.progress, 75)
    else if (/idealTree|fetch|http/i.test(last)) state.progress = Math.max(state.progress, 40)
    state.stage = last.slice(0, 120)
  }

  function install(): Promise<NapukettoInstallState> {
    if (activeTask) return activeTask
    const envReport = checkNapukettoEnv({ dataRoot: baseDir })
    if (!envReport.ok) {
      state.status = 'failed'
      state.error = envReport.message
      state.stage = '环境检查未通过'
      return Promise.resolve(snapshot())
    }
    const runtimeDir = napukettoRuntimeDir(baseDir)
    mkdirSync(runtimeDir, { recursive: true })
    const pkgFile = join(runtimeDir, 'package.json')
    if (!existsSync(pkgFile)) {
      writeFileSync(
        pkgFile,
        JSON.stringify(
          { name: 'aurabot-napuketto-runtime', private: true, version: '1.0.0' },
          null,
          2,
        ),
        'utf8',
      )
    }
    state.status = 'installing'
    state.progress = 12
    state.stage = '正在按需下载 Napuketto 运行组件…'
    state.error = ''
    state.logLines = []

    activeTask = new Promise<NapukettoInstallState>((resolveInstall) => {
      const npm = resolveNpmCommand()
      const args = [
        ...npm.argsPrefix,
        'install',
        '--no-audit',
        '--no-fund',
        '--omit=dev',
        ...NAPUKETTO_PACKAGES,
      ]
      const child = spawn(npm.command, args, {
        cwd: runtimeDir,
        shell: npm.shell,
        windowsHide: true,
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: '1',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      child.stdout?.on('data', (buf) => pushLog(String(buf)))
      child.stderr?.on('data', (buf) => pushLog(String(buf)))
      child.once('error', (error) => {
        state.status = 'failed'
        state.error = `安装失败：${error.message}`
        state.stage = '安装启动失败'
        activeTask = null
        resolveInstall(snapshot())
      })
      child.once('close', (code) => {
        activeTask = null
        if (code === 0 && isNapukettoRuntimeInstalled(baseDir)) {
          state.status = 'installed'
          state.progress = 100
          state.stage = '运行组件已就绪'
          state.installedAt = Date.now()
          state.error = ''
        } else {
          state.status = 'failed'
          state.error = state.logLines.at(-1) || `npm 安装退出码 ${code ?? 'unknown'}`
          state.stage = '安装未完成'
        }
        resolveInstall(snapshot())
      })
    })
    return activeTask
  }

  return { snapshot, install }
}

async function loadNapukettoRuntime(baseDir?: string) {
  const runtimeDir = napukettoRuntimeDir(baseDir)
  const pkgFile = join(runtimeDir, 'package.json')
  if (!isNapukettoRuntimeInstalled(baseDir) || !existsSync(pkgFile)) {
    throw new Error('Napuketto 运行组件尚未安装，请先在向导中点击安装')
  }
  const req = createRequire(pkgFile)
  const loaderEntry = req.resolve('@napuketto/loader')
  const kernelEntry = req.resolve('@napuketto/kernel')
  const adapterEntry = req.resolve('@napuketto/adapter')
  const networkEntry = req.resolve('@napuketto/network')
  const loader = await import(pathToFileURL(loaderEntry).href)
  const selfHostEntry = resolve(dirname(loaderEntry), 'host', 'self-host.cjs')
  const wrapperEntry = existsSync(selfHostEntry) ? ensureLifecycleWrapper(runtimeDir) : ''
  return {
    loader,
    kernelEntry,
    adapterEntry,
    networkEntry,
    selfHostEntry,
    wrapperEntry,
    runtimeDir,
  }
}

async function prepareNapukettoQqFiles(
  loader: any,
  dataRoot: string,
  onStage?: (stage: string) => void,
) {
  if (typeof loader.ensureQqFiles === 'function') {
    return loader.ensureQqFiles({ dataRoot, onStage })
  }
  return loader.resolveQqFiles({ dataRoot, qqPath: '', autoDownload: true, onStage })
}

interface TrackedNapukettoChild {
  child: ChildProcess
  loader?: any
  dataRoot: string
  uin?: string
}

const activeNapukettoChildren = new Set<TrackedNapukettoChild>()
let exitHooksInstalled = false

function killPidTreeSync(pid: number | undefined) {
  if (!pid || pid <= 0) return
  if (process.platform === 'win32') {
    try {
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 3000,
      })
    } catch {}
    return
  }
  try {
    process.kill(pid, 'SIGKILL')
  } catch {}
}

export function stopAllNapukettoProcesses(sync = false) {
  for (const entry of [...activeNapukettoChildren]) {
    activeNapukettoChildren.delete(entry)
    if (entry.uin && typeof entry.loader?.writeAccountStopSentinel === 'function') {
      try {
        entry.loader.writeAccountStopSentinel(entry.dataRoot, entry.uin)
      } catch {}
    }
    try {
      entry.child.stdin?.end()
    } catch {}
    if (entry.child.exitCode === null && !entry.child.killed) {
      if (sync) {
        killPidTreeSync(entry.child.pid)
      } else {
        stopChildProcess(entry.child, entry.loader, entry.dataRoot, entry.uin)
      }
    }
  }
}

function installProcessExitHooks() {
  if (exitHooksInstalled) return
  exitHooksInstalled = true
  process.once('exit', () => stopAllNapukettoProcesses(true))
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'] as const) {
    process.on(sig, () => stopAllNapukettoProcesses(true))
  }
}

function trackChild(child: ChildProcess, loader: any, dataRoot: string, uin?: string) {
  installProcessExitHooks()
  const entry: TrackedNapukettoChild = { child, loader, dataRoot, uin }
  activeNapukettoChildren.add(entry)
  child.once('exit', () => activeNapukettoChildren.delete(entry))
  return entry
}

function attachLineReader(child: ChildProcess, onLine: (line: string) => void) {
  let buffer = ''
  child.stdout?.on('data', (chunk) => {
    buffer += String(chunk)
    let idx = buffer.indexOf('\n')
    while (idx !== -1) {
      const line = buffer.slice(0, idx)
      buffer = buffer.slice(idx + 1)
      onLine(line)
      idx = buffer.indexOf('\n')
    }
  })
}

function stopChildProcess(
  child: ChildProcess | undefined,
  loader?: any,
  dataRoot?: string,
  uin?: string,
) {
  if (uin && typeof loader?.writeAccountStopSentinel === 'function' && dataRoot) {
    try {
      loader.writeAccountStopSentinel(dataRoot, uin)
    } catch {}
  }
  if (!child || child.exitCode !== null || child.killed) return
  try {
    child.stdin?.end()
  } catch {}
  try {
    child.kill('SIGTERM')
  } catch {}
  const timer = setTimeout(() => {
    if (child.exitCode === null && !child.killed) {
      killPidTreeSync(child.pid)
    }
  }, 2000)
  timer.unref?.()
}

async function stopScanChildGracefully(
  child: ChildProcess | undefined,
  loader: any,
  dataRoot: string,
  accountKey?: string,
) {
  if (!child || child.exitCode !== null) return
  try {
    if (child.stdin?.writable) {
      child.stdin.write(
        JSON.stringify({ v: 1, type: 'control', payload: { command: 'stop' } }) + '\n',
      )
    }
  } catch {}
  await new Promise<void>((resolveStop) => {
    if (child.exitCode !== null) return resolveStop()
    const timer = setTimeout(() => {
      stopChildProcess(child, loader, dataRoot, accountKey)
      resolveStop()
    }, 3000)
    timer.unref?.()
    child.once('exit', () => {
      clearTimeout(timer)
      resolveStop()
    })
  })
  clearStopSentinels(loader, dataRoot, accountKey)
}

interface NapukettoScanRecord {
  wizard: string
  phase: 'starting' | 'waiting' | 'scanned' | 'authorized' | 'failed'
  instance?: string
  message?: string
  image?: string
  appId?: string
  nickname?: string
  credentials?: NapukettoScanCredentials
  stop: AbortController
  child?: ChildProcess
  loader?: any
  cfgDir?: string
  accountKey?: string
}

export function napukettoScanSessions(baseDir?: string) {
  const scans = new Map<string, NapukettoScanRecord>()
  const dataRoot = napukettoRootDir(baseDir)

  function cancel(id: string) {
    const scan = scans.get(id)
    scans.delete(id)
    if (!scan) return
    scan.stop.abort()
    stopChildProcess(scan.child, scan.loader, scan.cfgDir || dataRoot, scan.accountKey)
  }

  function start(
    wizard: string,
    connectAccount: (
      ticket: string,
    ) => Promise<{ ok: boolean; instance?: string; message?: string }>,
    force = false,
  ) {
    if (!/^[0-9a-f]{32}$/.test(wizard)) throw new Error('无效的接入请求')
    for (const [existingId, existing] of scans) {
      if (existing.wizard !== wizard) continue
      if (!force && existing.phase !== 'failed' && !existing.stop.signal.aborted) {
        return existingId
      }
      cancel(existingId)
    }
    const id = randomUUID()
    const scan: NapukettoScanRecord = {
      wizard,
      phase: 'starting',
      message: '正在准备环境...',
      stop: new AbortController(),
    }
    scans.set(id, scan)
    const deadline = AbortSignal.timeout(10 * 60_000)
    deadline.addEventListener('abort', () => cancel(id), { once: true, signal: scan.stop.signal })

    const active = () => scans.get(id) === scan && !scan.stop.signal.aborted
    const fail = (message: string) => {
      if (!active()) return
      scan.phase = 'failed'
      scan.message = message
      delete scan.image
      stopChildProcess(scan.child, scan.loader, scan.cfgDir || dataRoot, scan.accountKey)
    }

    void (async () => {
      try {
        const envReport = checkNapukettoEnv({ dataRoot: baseDir })
        if (!envReport.ok) return fail(envReport.message)
        if (!envReport.runtimeInstalled) return fail('请先安装 Napuketto 按需运行组件')
        const runtime = await loadNapukettoRuntime(baseDir)
        if (!active()) return
        scan.loader = runtime.loader
        scan.message = '正在准备环境...'
        const qq = await prepareNapukettoQqFiles(runtime.loader, dataRoot, (stage) => {
          if (active() && scan.phase === 'starting') {
            scan.message = formatScanStageMessage(String(stage || ''))
          }
        })
        if (!active()) return
        const accountKey = `acct-${id.slice(0, 12)}`
        const cfgDir = join(napukettoAccountsDir(baseDir), accountKey)
        mkdirSync(cfgDir, { recursive: true })
        scan.cfgDir = cfgDir
        scan.accountKey = accountKey
        clearStopSentinels(runtime.loader, cfgDir, accountKey)
        const sandboxEnv = ensureNapukettoSandboxEnv(dataRoot, cfgDir)
        scan.message = '正在准备环境...'
        const launched = await runtime.loader.launchSelfHost({
          qq,
          kernelEntry: runtime.kernelEntry,
          adapterEntry: runtime.adapterEntry,
          networkEntry: runtime.networkEntry,
          ...(runtime.wrapperEntry ? { selfHostEntry: runtime.wrapperEntry } : {}),
          cfgDir,
          cwd: cfgDir,
          selfHost: true,
          ipc: true,
          qrOnly: true,
          stdio: ['pipe', 'pipe', 'pipe'],
          extraEnv: {
            ...sandboxEnv,
            ELECTRON_RUN_AS_NODE: '1',
            NAPUKETTO_DATA_ROOT: cfgDir,
            AURABOT_PARENT_PID: String(process.pid),
            ...(runtime.selfHostEntry
              ? { AURABOT_NAPUKETTO_SELF_HOST: runtime.selfHostEntry }
              : {}),
          },
          onStage: (stage: string) => {
            if (active() && scan.phase === 'starting') {
              scan.message = formatScanStageMessage(String(stage || ''))
            }
          },
        })
        const child: ChildProcess = launched?.child ?? launched
        if (!active()) {
          stopChildProcess(child, runtime.loader, cfgDir, accountKey)
          return
        }
        if (!child || typeof child.once !== 'function') {
          return fail('Napuketto 进程句柄异常，请重试或改用外置 OneBot V11')
        }
        scan.child = child
        trackChild(child, runtime.loader, cfgDir, accountKey)
        let stderrTail = ''
        child.stderr?.on('data', (chunk) => {
          stderrTail = (stderrTail + String(chunk)).slice(-600)
        })
        let handledLogin = false
        let pendingLogin: { uin: string; nick: string } | null = null
        let readyFallbackTimer: ReturnType<typeof setTimeout> | undefined
        let lastErrorLog = ''
        const finalizeAuthorized = (uin: string, nick: string) => {
          if (handledLogin || !active()) return
          handledLogin = true
          if (readyFallbackTimer) {
            clearTimeout(readyFallbackTimer)
            readyFallbackTimer = undefined
          }
          void (async () => {
            try {
              await new Promise((r) => setTimeout(r, 400))
              if (!active()) return
              const port = await allocateLocalPort()
              const wsToken = randomBytes(16).toString('hex')
              scan.appId = uin
              scan.nickname = nick
              scan.credentials = {
                selfId: uin,
                nickname: nick,
                wsUrl: `ws://127.0.0.1:${port}`,
                wsToken,
                accountDir: accountKey,
              }
              scan.phase = 'authorized'
              scan.message = `扫码登录成功：${nick ? `${nick}（${uin}）` : uin}`
              delete scan.image
              await stopScanChildGracefully(scan.child, scan.loader, cfgDir, accountKey)
              const result = await connectAccount(id)
              if (scans.get(id) !== scan) return
              delete scan.credentials
              if (result.ok) scan.instance = result.instance
              else fail(result.message || '保存 Napuketto 连接参数失败')
            } catch (error) {
              fail((error as Error).message || '完成登录后初始化适配器失败')
            }
          })()
        }
        attachLineReader(child, (line) => {
          if (!active()) return
          const parsed = parseNapukettoStdoutLine(line)
          if (!parsed) return
          if (parsed.kind === 'qr') {
            void qrPayloadToDataUrl(parsed.pngBase64, parsed.qrcodeUrl).then((image) => {
              if (!active() || !image || handledLogin || pendingLogin) return
              scan.image = image
              scan.phase = 'waiting'
              scan.message = '请用手机 QQ 扫描二维码并确认登录'
            })
            return
          }
          if (parsed.kind === 'login') {
            if (parsed.state === 'waiting_scan') {
              void qrPayloadToDataUrl(parsed.pngBase64, parsed.qrcodeUrl).then((image) => {
                if (!active() || handledLogin || pendingLogin) return
                if (image) scan.image = image
                if (scan.image) {
                  scan.phase = 'waiting'
                  scan.message = '请用手机 QQ 扫描二维码并确认登录'
                } else {
                  scan.message = '正在准备环境...'
                }
              })
            } else if (parsed.state === 'scanned') {
              scan.phase = 'scanned'
              scan.message = '已扫码，请在手机 QQ 上点击确认登录'
            } else if (parsed.state === 'failed') {
              fail(parsed.message || '扫码登录失败，请重试或改用外置 OneBot V11')
            } else if (
              parsed.state === 'logged_in' &&
              parsed.uin &&
              !handledLogin &&
              !pendingLogin
            ) {
              pendingLogin = { uin: parsed.uin, nick: parsed.nick || '' }
              scan.phase = 'scanned'
              scan.message = '已确认登录，正在初始化并保存登录状态…'
              delete scan.image
              readyFallbackTimer = setTimeout(() => {
                if (pendingLogin && !handledLogin) {
                  finalizeAuthorized(pendingLogin.uin, pendingLogin.nick)
                }
              }, 12_000)
              readyFallbackTimer.unref?.()
            }
            return
          }
          if (parsed.kind === 'status') {
            if (parsed.phase === 'failed') {
              fail(parsed.errorMessage || parsed.message || 'Napuketto 进程启动失败')
            } else if (parsed.phase === 'ready' && (pendingLogin || parsed.uin) && !handledLogin) {
              const uin = parsed.uin || pendingLogin?.uin || ''
              const nick = parsed.nick || pendingLogin?.nick || ''
              if (uin) finalizeAuthorized(uin, nick)
            }
            return
          }
          if (parsed.kind === 'log' && (parsed.level === 'error' || parsed.level === 'fatal')) {
            lastErrorLog = parsed.message
          }
        })
        child.once('error', (error) => {
          if (readyFallbackTimer) clearTimeout(readyFallbackTimer)
          if (!handledLogin && scan.phase !== 'authorized' && scan.phase !== 'failed') {
            fail(`拉起 Napuketto 进程失败：${error.message}`)
          }
        })
        child.once('exit', (code, signal) => {
          if (readyFallbackTimer) clearTimeout(readyFallbackTimer)
          if (pendingLogin && !handledLogin && active()) {
            finalizeAuthorized(pendingLogin.uin, pendingLogin.nick)
            return
          }
          if (!handledLogin && active() && scan.phase !== 'authorized' && scan.phase !== 'failed') {
            fail(
              lastErrorLog ||
                stderrTail.trim() ||
                `Napuketto 扫码进程已退出（${code !== null ? `退出码 ${code}` : `信号 ${signal ?? 'unknown'}`}），可改用外置 OneBot V11`,
            )
          }
        })
      } catch (error) {
        fail((error as Error).message || 'Napuketto 启动失败，可改用外置 OneBot V11')
      }
    })()

    return id
  }

  return {
    start,
    cancel,
    status(id: string) {
      const scan = scans.get(id)
      return scan
        ? {
            phase: scan.phase,
            image: scan.image,
            appId: scan.appId,
            nickname: scan.nickname,
            instance: scan.instance,
            message: scan.message,
          }
        : { phase: 'expired' as const }
    },
    credentials(id: string, wizard: string) {
      const scan = scans.get(id)
      return scan?.wizard === wizard && scan.phase === 'authorized' ? scan.credentials : undefined
    },
    dispose() {
      for (const id of [...scans.keys()]) cancel(id)
    },
  }
}

export interface ManagedNapukettoHost {
  wsUrl: string
  wsToken: string
  latestQr: () => string
  stop: () => void
}

export async function startNapukettoHost(opts: {
  selfId: string
  wsUrl: string
  wsToken: string
  accountDir?: string
  dataRoot?: string
  signal?: AbortSignal
  log?: {
    info: (...args: any[]) => void
    warn: (...args: any[]) => void
    debug?: (...args: any[]) => void
  }
  onQr?: (dataUrl: string) => void
}): Promise<ManagedNapukettoHost> {
  const envReport = checkNapukettoEnv({ dataRoot: opts.dataRoot })
  if (!envReport.ok) throw new Error(envReport.message)
  if (!envReport.runtimeInstalled)
    throw new Error('Napuketto 运行组件尚未安装，请先在添加机器人向导中安装')

  const runtime = await loadNapukettoRuntime(opts.dataRoot)
  opts.signal?.throwIfAborted()
  const dataRoot = napukettoRootDir(opts.dataRoot)
  const qq = await prepareNapukettoQqFiles(runtime.loader, dataRoot, (stage) => {
    opts.log?.info('[napuketto]', stage)
  })
  opts.signal?.throwIfAborted()

  let port = 0
  try {
    port = Number(new URL(opts.wsUrl).port || 0)
  } catch {}
  if (!port || port < 1024 || port > 65535 || !(await isLocalPortAvailable(port))) {
    port = await allocateLocalPort()
  }
  const wsToken = opts.wsToken || randomBytes(16).toString('hex')
  const wsUrl = `ws://127.0.0.1:${port}`
  const safeAccount = String(opts.accountDir || `uin-${opts.selfId || 'default'}`).replace(
    /[^a-zA-Z0-9._-]/g,
    '_',
  )
  const cfgDir = join(napukettoAccountsDir(opts.dataRoot), safeAccount)
  mkdirSync(cfgDir, { recursive: true })
  clearStopSentinels(runtime.loader, cfgDir, safeAccount)
  const sandboxEnv = ensureNapukettoSandboxEnv(dataRoot, cfgDir)

  const configJson = JSON.stringify(buildNapukettoConfig(opts.selfId, port, wsToken))
  const launched = await runtime.loader.launchSelfHost({
    qq,
    kernelEntry: runtime.kernelEntry,
    adapterEntry: runtime.adapterEntry,
    networkEntry: runtime.networkEntry,
    ...(runtime.wrapperEntry ? { selfHostEntry: runtime.wrapperEntry } : {}),
    cfgDir,
    cwd: cfgDir,
    selfHost: true,
    quickUin: opts.selfId || undefined,
    stdio: ['pipe', 'pipe', 'pipe'],
    extraEnv: {
      ...sandboxEnv,
      ELECTRON_RUN_AS_NODE: '1',
      NAPUKETTO_DATA_ROOT: cfgDir,
      NAPUKETTO_CONFIG_JSON: configJson,
      AURABOT_PARENT_PID: String(process.pid),
      ...(runtime.selfHostEntry ? { AURABOT_NAPUKETTO_SELF_HOST: runtime.selfHostEntry } : {}),
    },
    onStage: (stage: string) => opts.log?.info('[napuketto]', stage),
  })
  const child: ChildProcess = launched?.child ?? launched
  if (opts.signal?.aborted) {
    stopChildProcess(child, runtime.loader, cfgDir, safeAccount)
    opts.signal.throwIfAborted()
  }
  if (!child || typeof child.once !== 'function') {
    throw new Error('Napuketto 进程句柄异常，请检查日志或切换外置 OneBot V11')
  }
  trackChild(child, runtime.loader, cfgDir, safeAccount)

  let qrDataUrl = ''
  let earlyExitError = ''
  const startAbort = new AbortController()
  const onParentAbort = () => startAbort.abort()
  opts.signal?.addEventListener('abort', onParentAbort, { once: true })
  attachLineReader(child, (line) => {
    const parsed = parseNapukettoStdoutLine(line)
    if (parsed?.kind === 'qr') {
      void qrPayloadToDataUrl(parsed.pngBase64, parsed.qrcodeUrl).then((url) => {
        if (!url) return
        qrDataUrl = url
        opts.onQr?.(url)
      })
    } else if (parsed?.kind === 'status' && parsed.phase === 'failed') {
      earlyExitError = parsed.errorMessage || parsed.message || 'Napuketto 启动失败'
      startAbort.abort()
    }
  })
  child.stderr?.on('data', (chunk) => {
    const text = String(chunk).trim()
    if (text) opts.log?.debug?.('[napuketto]', text.slice(0, 300))
  })
  child.once('exit', (code, signal) => {
    if (!earlyExitError) {
      earlyExitError = `内置 Napuketto 进程提前退出（${code !== null ? `退出码 ${code}` : `信号 ${signal ?? 'unknown'}`}）`
    }
    startAbort.abort()
  })

  const stop = () => stopChildProcess(child, runtime.loader, cfgDir, safeAccount)
  opts.signal?.addEventListener('abort', stop, { once: true })

  const opened = await waitForPort(port, 45_000, startAbort.signal)
  opts.signal?.removeEventListener('abort', onParentAbort)
  if (!opened) {
    stop()
    throw new Error(
      earlyExitError ||
        '内置 Napuketto OneBot V11 本地端口启动超时（45 秒），请检查日志或切换外置 OneBot V11',
    )
  }

  return {
    wsUrl,
    wsToken,
    latestQr: () => qrDataUrl,
    stop,
  }
}
