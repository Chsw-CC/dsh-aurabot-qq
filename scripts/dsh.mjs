// 启动 DeepSeek Harness，并决定插件用哪种形态跑。
//
//   pnpm run dev    开发模式：AURABOT_DEV=1 → 插件入口换成 dev.mjs（直接跑 src/**/*.ts），
//                   同时起前端 esbuild watch。改 .ts 保存即热重载，没有 lib/ 参与。
//   pnpm run start  生产模式：AURABOT_DEV=0 → index.mjs → lib/（编译产物），和用户装的包一样。
//
// Windows 双击 start-dev.bat 会确认 Harness 安装路径、固定端口并打开浏览器。
import { availablePort, launcherNetwork } from './console-network.mjs'
import { spawn } from 'node:child_process'
import { createWriteStream, mkdirSync, existsSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

const mode = process.argv[2] === 'start' ? 'start' : 'dev'
const dev = mode === 'dev'
const desktop = dev && process.argv.includes('--desktop')
const network = launcherNetwork(desktop ? { ...process.env, DSH_PORT: '8787' } : process.env)

function resolveBin() {
  if (process.env.DSH_BIN) return process.env.DSH_BIN
  const homes = [process.env.DSH_HOME, join(homedir(), 'AppData', 'Local', 'Programs'), 'D:/software_apps/DeepSeekharness/dsh'].filter(Boolean)
  for (const home of homes) {
    const hit = join(home, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
    if (existsSync(hit)) return hit
  }
  throw new Error('找不到 DSH：设置 DSH_BIN=<.../@deepseek-ai/dsh/lib/bin.js>，或把 dsh 加进 PATH')
}

const env = { ...process.env, AURABOT_DEV: dev ? '1' : '0' }

const children = []
const logDir = join(import.meta.dirname, '..', 'data')
if (dev) mkdirSync(logDir, { recursive: true })
const logFile = name => createWriteStream(join(logDir, name), { flags: 'a', mode: 0o600 })
const outLog = dev ? logFile('dev.out.log') : null
const errLog = dev ? logFile('dev.err.log') : null

function forward(child) {
  child.stdout.pipe(process.stdout, { end: false })
  child.stderr.pipe(process.stderr, { end: false })
  if (outLog) child.stdout.pipe(outLog, { end: false })
  if (errLog) child.stderr.pipe(errLog, { end: false })
  children.push(child)
}

process.once('beforeExit', () => { outLog?.end(); errLog?.end() })

function hostArgs(bin) {
  const args = [bin, '--profile', 'web']
  if (!dev) return args
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-hmr-'))
  const patch = join(dir, 'hmr.yml')
  const base = pathToFileURL(join(import.meta.dirname, '..') + '/').href
  writeFileSync(patch, JSON.stringify([{ id: 'hmr', disabled: false, config: { base, root: ['src', 'packages', 'dev.mjs'] } }]))
  args.push('--patch', patch)
  process.once('exit', () => { try { unlinkSync(patch); rmdirSync(dir) } catch {} })
  return args
}
let compiler
async function startConsole(args, firstPort, lastPort) {
  let port
  try { port = await availablePort(network.host, firstPort, lastPort) }
  catch (error) {
    if (desktop && error.message === '配置范围内的控制台端口均被占用')
      throw Error(`${network.host}:8787 已被占用。请先正常关闭旧的 Harness 或释放该端口，再双击 start-dev.bat。`)
    if (firstPort >= network.preferredPort && network.portStart < network.preferredPort && lastPort === network.portEnd &&
        error.message === '配置范围内的控制台端口均被占用') return startConsole(args, network.portStart, network.preferredPort - 1)
    throw error
  }
  if (dev && !compiler) {
    compiler = spawn(process.execPath, [join(import.meta.dirname, 'dev.mjs')], { stdio: ['inherit', 'pipe', 'pipe'], env })
    forward(compiler)
  }
  const noOpen = !desktop || process.argv.includes('--no-open')
  const child = spawn(process.execPath, [...args, ...(noOpen ? ['--no-open'] : []), ...(desktop || process.env.DSH_HOST ? ['--host',network.host] : []), '--port', String(port)],
    { stdio: ['inherit', 'pipe', 'pipe'], env: { ...env, AURABOT_CONSOLE_PORT: String(port) } })
  forward(child)
  let conflict = false
  for (const source of [child.stdout, child.stderr]) {
    let tail = ''
    source.on('data', chunk => {
      const message = tail + chunk.toString()
      if (message.includes('EADDRINUSE') && message.includes(String(port))) conflict = true
      tail = message.slice(-256)
    })
  }
  const status = `[dsh] ${dev ? '开发' : '生产'}模式，监听 ${process.env.DSH_HOST || 'DSH 配置地址'}，端口 ${port || '自动分配'}`
  console.log(status)
  outLog?.write(status + '\n')
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve) })
  if (code && conflict && desktop) throw Error('8787 在启动期间已被占用。请释放端口后重试。')
  if (code && conflict && port && port <= lastPort) return startConsole(args, port + 1, lastPort)
  return code ?? 0
}

const stop = () => children.forEach(c => { if (c.exitCode === null) c.kill() })
process.on('SIGINT', () => { stop(); process.exit(0) })
process.on('SIGTERM', () => { stop(); process.exit(0) })
try {
  let bin
  if (desktop) {
    const [major, minor] = process.versions.node.split('.').map(Number)
    if (major < 22 || (major === 22 && minor < 18)) throw Error('开发模式需要 Node.js 22.18 或更高版本。')
    try { await import('./bundle-client.mjs') }
    catch (error) { throw Error('前端编译器加载失败。请先在仓库根目录运行 pnpm install --frozen-lockfile。\n' + error.message) }
    const { desktopHarness } = await import('./desktop-dev.mjs')
    bin = await desktopHarness(process.argv.includes('--configure'))
  } else bin = resolveBin()
  process.exitCode = await startConsole(hostArgs(bin), network.preferredPort, desktop ? network.preferredPort : network.portEnd)
}
catch (error) {
  console.error('[dsh]', error.message)
  errLog?.write('[dsh] ' + error.message + '\n')
  process.exitCode = 1
}
finally { stop() }
