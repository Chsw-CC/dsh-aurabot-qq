import { spawn, type ChildProcess } from 'node:child_process'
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

function hasLocalQqNt(
  platform: string,
  baseDir?: string,
  exists: (file: string) => boolean = existsSync,
): boolean {
  if (exists(join(napukettoRootDir(baseDir), 'qq-files'))) return true
  if (platform === 'win32') {
    const roots = [
      process.env.ProgramFiles && join(process.env.ProgramFiles, 'Tencent', 'QQNT', 'QQ.exe'),
      process.env['ProgramFiles(x86)'] &&
        join(process.env['ProgramFiles(x86)'], 'Tencent', 'QQNT', 'QQ.exe'),
      'C:\\Program Files\\Tencent\\QQNT\\QQ.exe',
    ].filter(Boolean) as string[]
    return roots.some((file) => exists(file))
  }
  if (platform === 'linux') {
    return exists('/opt/QQ/qq') || exists('/opt/QQ/resources/app/wrapper.node')
  }
  return false
}

export function checkNapukettoEnv(opts?: {
  dataRoot?: string
  nodeVersion?: string
  platform?: string
  arch?: string
  electron?: boolean
  exists?: (file: string) => boolean
}): NapukettoEnvReport {
  const platform = opts?.platform ?? process.platform
  const arch = opts?.arch ?? process.arch
  const nodeVersion = opts?.nodeVersion ?? process.versions.node
  const electron =
    opts?.electron ?? Boolean((process.versions as Record<string, string | undefined>).electron)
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
  const nodeOk = compareSemver(nodeVersion, NAPUKETTO_MIN_NODE) >= 0
  checks.push({
    id: 'node',
    label: `Node.js >= ${NAPUKETTO_MIN_NODE}`,
    ok: nodeOk,
    detail: nodeOk
      ? `当前 v${nodeVersion.replace(/^v/i, '')}，满足要求`
      : `当前 v${nodeVersion.replace(/^v/i, '')}，需要 >= v${NAPUKETTO_MIN_NODE}（或使用外置 OneBot V11）`,
    fatal: true,
  })

  const supportedPlatform =
    (platform === 'win32' && arch === 'x64') ||
    (platform === 'linux' && (arch === 'x64' || arch === 'arm64'))
  checks.push({
    id: 'platform',
    label: '系统与架构支持',
    ok: supportedPlatform,
    detail: supportedPlatform
      ? `${platform}/${arch} 已支持`
      : `${platform}/${arch} 暂不支持内置 Napuketto（支持 win32-x64 / linux-x64 / linux-arm64）`,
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
      detail: '已检测到 Electron 宿主，启动子进程时会自动注入 ELECTRON_RUN_AS_NODE=1',
      fatal: false,
    })
  }

  const qqOk = hasLocalQqNt(platform, opts?.dataRoot, exists)
  checks.push({
    id: 'qqnt',
    label: 'QQ NT 运行文件',
    ok: qqOk,
    detail: qqOk
      ? '已检测到本机或缓存的 QQ NT 文件'
      : '首次扫码时会自动下载并提取 QQ NT 运行文件（约 300MB）',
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
  return { loader, kernelEntry, adapterEntry, networkEntry, runtimeDir }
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
  if (!child || child.killed) return
  try {
    child.kill('SIGTERM')
  } catch {}
  const timer = setTimeout(() => {
    if (!child.killed) {
      try {
        child.kill('SIGKILL')
      } catch {}
    }
  }, 2500)
  timer.unref?.()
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
}

export function napukettoScanSessions(baseDir?: string) {
  const scans = new Map<string, NapukettoScanRecord>()
  const dataRoot = napukettoRootDir(baseDir)

  function cancel(id: string) {
    const scan = scans.get(id)
    scans.delete(id)
    if (!scan) return
    scan.stop.abort()
    stopChildProcess(scan.child, scan.loader, dataRoot, scan.appId)
  }

  function start(
    wizard: string,
    connectAccount: (
      ticket: string,
    ) => Promise<{ ok: boolean; instance?: string; message?: string }>,
  ) {
    if (!/^[0-9a-f]{32}$/.test(wizard)) throw new Error('无效的接入请求')
    for (const [existingId, existing] of scans) {
      if (existing.wizard === wizard) cancel(existingId)
    }
    const id = randomUUID()
    const scan: NapukettoScanRecord = {
      wizard,
      phase: 'starting',
      message: '正在检查环境并准备 QQ 运行时…',
      stop: new AbortController(),
    }
    scans.set(id, scan)
    const deadline = AbortSignal.timeout(5 * 60_000)
    deadline.addEventListener('abort', () => cancel(id), { once: true, signal: scan.stop.signal })

    const active = () => scans.get(id) === scan && !scan.stop.signal.aborted
    const fail = (message: string) => {
      if (!active()) return
      scan.phase = 'failed'
      scan.message = message
      delete scan.image
      stopChildProcess(scan.child, scan.loader, dataRoot, scan.appId)
    }

    void (async () => {
      try {
        const envReport = checkNapukettoEnv({ dataRoot: baseDir })
        if (!envReport.ok) return fail(envReport.message)
        if (!envReport.runtimeInstalled) return fail('请先安装 Napuketto 按需运行组件')
        const runtime = await loadNapukettoRuntime(baseDir)
        if (!active()) return
        scan.loader = runtime.loader
        scan.message = '正在定位或准备 QQ NT 文件…'
        const qq = await runtime.loader.resolveQqFiles({
          dataRoot,
          onStage: (stage: string) => {
            if (active()) scan.message = String(stage || '正在准备 QQ NT 文件…')
          },
        })
        if (!active()) return
        const accountKey = `acct-${id.slice(0, 12)}`
        const cfgDir = join(napukettoAccountsDir(baseDir), accountKey)
        mkdirSync(cfgDir, { recursive: true })
        scan.message = '正在拉起扫码登录进程…'
        const child: ChildProcess = runtime.loader.launchSelfHost({
          qq,
          kernelEntry: runtime.kernelEntry,
          adapterEntry: runtime.adapterEntry,
          networkEntry: runtime.networkEntry,
          cfgDir,
          selfHost: true,
          ipc: true,
          qrOnly: true,
          stdio: ['pipe', 'pipe', 'pipe'],
          extraEnv: {
            ELECTRON_RUN_AS_NODE: '1',
            NAPUKETTO_DATA_ROOT: dataRoot,
          },
        })
        scan.child = child
        let stderrTail = ''
        child.stderr?.on('data', (chunk) => {
          stderrTail = (stderrTail + String(chunk)).slice(-600)
        })
        let handledLogin = false
        attachLineReader(child, (line) => {
          if (!active()) return
          const parsed = parseNapukettoStdoutLine(line)
          if (!parsed) return
          if (parsed.kind === 'qr') {
            void qrPayloadToDataUrl(parsed.pngBase64, parsed.qrcodeUrl).then((image) => {
              if (!active() || !image || handledLogin) return
              scan.image = image
              scan.phase = 'waiting'
              scan.message = '请用手机 QQ 扫描二维码并确认登录'
            })
            return
          }
          if (parsed.kind === 'login') {
            if (parsed.state === 'waiting_scan') {
              void qrPayloadToDataUrl(parsed.pngBase64, parsed.qrcodeUrl).then((image) => {
                if (!active() || handledLogin) return
                if (image) scan.image = image
                scan.phase = 'waiting'
                scan.message = '请用手机 QQ 扫描二维码并确认登录'
              })
            } else if (parsed.state === 'scanned') {
              scan.phase = 'scanned'
              scan.message = '已扫码，请在手机 QQ 上点击确认登录'
            } else if (parsed.state === 'failed') {
              fail(parsed.message || '扫码登录失败，请重试或改用外置 OneBot V11')
            } else if (parsed.state === 'logged_in' && parsed.uin && !handledLogin) {
              handledLogin = true
              void (async () => {
                try {
                  const port = await allocateLocalPort()
                  const wsToken = randomBytes(16).toString('hex')
                  scan.appId = parsed.uin
                  scan.nickname = parsed.nick || ''
                  scan.credentials = {
                    selfId: parsed.uin!,
                    nickname: parsed.nick || '',
                    wsUrl: `ws://127.0.0.1:${port}`,
                    wsToken,
                    accountDir: accountKey,
                  }
                  scan.phase = 'authorized'
                  scan.message = `扫码登录成功：${parsed.nick ? `${parsed.nick}（${parsed.uin}）` : parsed.uin}`
                  delete scan.image
                  stopChildProcess(scan.child, scan.loader, dataRoot, parsed.uin)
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
            return
          }
          if (parsed.kind === 'status') {
            if (parsed.phase === 'failed') {
              fail(parsed.errorMessage || parsed.message || 'Napuketto 进程启动失败')
            } else if (parsed.message && !handledLogin && scan.phase === 'starting') {
              scan.message = parsed.message
            }
          }
        })
        child.once('error', (error) => {
          if (!handledLogin) fail(`拉起 Napuketto 进程失败：${error.message}`)
        })
        child.once('exit', (code) => {
          if (!handledLogin && active() && scan.phase !== 'authorized') {
            fail(
              stderrTail.trim() ||
                `Napuketto 扫码进程已退出（退出码 ${code ?? 'unknown'}），可改用外置 OneBot V11`,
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
  const qq = await runtime.loader.resolveQqFiles({
    dataRoot,
    onStage: (stage: string) => opts.log?.info('[napuketto]', stage),
  })
  opts.signal?.throwIfAborted()

  let port = 0
  try {
    port = Number(new URL(opts.wsUrl).port || 0)
  } catch {}
  if (!port || port < 1024 || port > 65535) port = await allocateLocalPort()
  const wsToken = opts.wsToken || randomBytes(16).toString('hex')
  const wsUrl = `ws://127.0.0.1:${port}`
  const safeAccount = String(opts.accountDir || `uin-${opts.selfId || 'default'}`).replace(
    /[^a-zA-Z0-9._-]/g,
    '_',
  )
  const cfgDir = join(napukettoAccountsDir(opts.dataRoot), safeAccount)
  mkdirSync(cfgDir, { recursive: true })

  const configJson = JSON.stringify(buildNapukettoConfig(opts.selfId, port, wsToken))
  const child: ChildProcess = runtime.loader.launchSelfHost({
    qq,
    kernelEntry: runtime.kernelEntry,
    adapterEntry: runtime.adapterEntry,
    networkEntry: runtime.networkEntry,
    cfgDir,
    selfHost: true,
    quickUin: opts.selfId || undefined,
    stdio: ['ignore', 'pipe', 'pipe'],
    extraEnv: {
      ELECTRON_RUN_AS_NODE: '1',
      NAPUKETTO_DATA_ROOT: dataRoot,
      NAPUKETTO_CONFIG_JSON: configJson,
    },
  })

  let qrDataUrl = ''
  attachLineReader(child, (line) => {
    const parsed = parseNapukettoStdoutLine(line)
    if (parsed?.kind === 'qr') {
      void qrPayloadToDataUrl(parsed.pngBase64, parsed.qrcodeUrl).then((url) => {
        if (!url) return
        qrDataUrl = url
        opts.onQr?.(url)
      })
    }
  })
  child.stderr?.on('data', (chunk) => {
    const text = String(chunk).trim()
    if (text) opts.log?.debug?.('[napuketto]', text.slice(0, 300))
  })

  const stop = () => stopChildProcess(child, runtime.loader, dataRoot, opts.selfId)
  opts.signal?.addEventListener('abort', stop, { once: true })

  const opened = await waitForPort(port, 45_000, opts.signal)
  if (!opened) {
    stop()
    throw new Error(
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
