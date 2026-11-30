// 启动 DeepSeek Harness，并决定插件用哪种形态跑。
//
//   pnpm run dev    开发模式：AURABOT_DEV=1 → 插件入口换成 dev.mjs（直接跑 src/**/*.ts），
//                   同时起前端 esbuild watch。改 .ts 保存即热重载，没有 lib/ 参与。
//   pnpm run start  生产模式：AURABOT_DEV=0 → index.mjs → lib/（编译产物），和用户装的包一样。
//
// DSH 可执行文件按这个顺序找：DSH_BIN → 环境变量 DSH_HOME 下的 @deepseek-ai/dsh → PATH 里的 dsh。
import { availablePort, readConsoleNetwork } from './console-network.mjs'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

const mode = process.argv[2] === 'start' ? 'start' : 'dev'
let network = await readConsoleNetwork(process.env)
const dev = mode === 'dev'

function resolveBin() {
  if (process.env.DSH_BIN) return process.env.DSH_BIN
  const homes = [process.env.DSH_HOME, join(homedir(), 'AppData', 'Local', 'Programs'), 'D:/software_apps/DeepSeekharness/dsh'].filter(Boolean)
  for (const home of homes) {
    const hit = join(home, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
    if (existsSync(hit)) return hit
  }
  throw new Error('找不到 DSH：设置 DSH_BIN=<.../@deepseek-ai/dsh/lib/bin.js>，或把 dsh 加进 PATH')
}

const bin = resolveBin()
const env = { ...process.env, AURABOT_DEV: dev ? '1' : '0' }

const children = []
const run = (args) => {
  const child = spawn(process.execPath, args, { stdio: 'inherit', env })
  children.push(child)
  return child
}

if (dev) run([join(import.meta.dirname, 'dev.mjs')]) // 前端增量编译
const args = [bin, '--profile', 'web']
if (dev) {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-hmr-'))
  const patch = join(dir, 'hmr.yml')
  const base = pathToFileURL(join(import.meta.dirname, '..') + '/').href
  writeFileSync(patch, JSON.stringify([{ id: 'hmr', disabled: false, config: { base, root: ['src', 'packages', 'dev.mjs'] } }]))
  args.push('--patch', patch)
  process.once('exit', () => { try { unlinkSync(patch); rmdirSync(dir) } catch {} })
}
async function startConsole(firstPort, lastPort = network.portEnd) {
  let port
  try { port = await availablePort(network.host, firstPort, lastPort) }
  catch (error) {
    if (firstPort >= network.preferredPort && network.portStart < network.preferredPort && lastPort === network.portEnd &&
        error.message === '配置范围内的控制台端口均被占用') return startConsole(network.portStart, network.preferredPort - 1)
    throw error
  }
  const child = spawn(process.execPath, [...args, '--no-open', '--host', network.host, '--port', String(port)],
    { stdio: ['inherit', 'pipe', 'pipe', 'ipc'], env: { ...env, AURABOT_MANAGED_HOST: network.host, AURABOT_CONSOLE_PORT: String(port) } })
  children.push(child)
  let rebind = false
  child.on('message', message => {
    if (message === 'aurabot:rebind-console' && !rebind) { rebind = true; child.kill() }
  })
  let conflict = false
  for (const [source, output] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
    let tail = ''
    source.on('data', chunk => {
      const message = tail + chunk.toString()
      if (message.includes('EADDRINUSE') && message.includes(String(port))) conflict = true
      tail = message.slice(-256)
    })
    source.pipe(output, { end: false })
  }
  console.log(`[dsh] ${dev ? '开发' : '生产'}模式，监听 ${network.host}，端口 ${port || '自动分配'}`)
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve) })
  children.splice(children.indexOf(child), 1)
  if (rebind) {
    network = await readConsoleNetwork(process.env)
    return startConsole(port || network.preferredPort)
  }
  if (code && conflict && port && port <= lastPort) return startConsole(port + 1, lastPort)
  return code ?? 0
}

const stop = () => children.forEach(c => { if (c.exitCode === null) c.kill() })
process.on('SIGINT', () => { stop(); process.exit(0) })
process.on('SIGTERM', () => { stop(); process.exit(0) })
try { process.exitCode = await startConsole(network.preferredPort) }
catch (error) { console.error('[dsh]', error.message); process.exitCode = 1 }
finally { stop() }
