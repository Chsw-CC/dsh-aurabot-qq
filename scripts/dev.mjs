import {
  existsSync,
  closeSync,
  openSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  watch,
} from 'node:fs'
import { spawn } from 'node:child_process'
import { join, dirname } from 'node:path'
import { storageRoot } from '../src/core/store/version-root.ts'
import { importPreviousV2 } from '../src/core/store/import-version.ts'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const dataRoot = storageRoot()
importPreviousV2(dataRoot)
const DATA_DIR = existsSync(join(dataRoot, 'config/.layout-v2'))
  ? join(dataRoot, 'data/framework')
  : dataRoot
const PID_FILE = join(DATA_DIR, 'dev-build.pid')
const LOCK_FILE = join(DATA_DIR, 'dev-build.lock')
const OUT_FILE = join(ROOT, 'dist', 'client.js')

function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function runningPids() {
  try {
    return readFileSync(PID_FILE, 'utf8').trim().split(/\s+/).map(Number).filter(Boolean)
  } catch {
    return []
  }
}

function lockHeldByOther() {
  try {
    const pid = Number(readFileSync(LOCK_FILE, 'utf8').trim())
    return pid > 0 && pid !== process.pid && alive(pid)
  } catch {
    return false
  }
}

function writePidFile(pids) {
  try {
    if (pids.length) writeFileSync(PID_FILE, pids.join(' '), 'utf8')
    else rmSync(PID_FILE, { force: true })
  } catch {}
}

mkdirSync(DATA_DIR, { recursive: true })

const existing = runningPids()
if (existing.length && existing.every(alive)) {
  console.log(`[dev] 后台编译已在运行 (pid ${existing.join(', ')})`)
  process.exit(0)
}

if (lockHeldByOther()) {
  console.log('[dev] 另一个实例正在启动后台编译，交给它')
  process.exit(0)
}

let lockFd
try {
  rmSync(LOCK_FILE, { force: true })
  lockFd = openSync(LOCK_FILE, 'wx')
  writeFileSync(lockFd, String(process.pid))
} catch {
  console.log('[dev] 抢锁失败，另一个实例已经在起了')
  process.exit(0)
}

function releaseLock() {
  try {
    closeSync(lockFd)
  } catch {}
  try {
    rmSync(LOCK_FILE, { force: true })
  } catch {}
}

rmSync(PID_FILE, { force: true })

let watchClient
try {
  ;({ watchClient } = await import('./bundle-client.mjs'))
} catch (error) {
  releaseLock()
  console.error('[dev] 前端打包器加载失败：' + error.message)
  process.exit(1)
}

let context
try {
  context = await watchClient(OUT_FILE, (size) => {
    console.log(`[dev] dist/client.js 已更新（${size} 字节）`)
  })
} catch (error) {
  releaseLock()
  console.error('[dev] 前端 watch 没起来：' + error.message)
  process.exit(1)
}

writePidFile([process.pid])
releaseLock()
console.log('[dev] 已启动后台编译：src/packages -> lib（tsc）、client -> dist（esbuild）')

let building = false
let again = false
let rebuildTimer = null
function rebuild() {
  if (building) {
    again = true
    return
  }
  building = true
  const proc = spawn(
    process.execPath,
    [join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.json'],
    { cwd: ROOT, stdio: 'inherit', windowsHide: true },
  )
  proc.on('exit', (code) => {
    building = false
    if (code) console.error(`[dev] 后端编译失败（退出码 ${code}），看上面的类型错误`)
    else console.log('[dev] lib 已更新')
    if (again) {
      again = false
      setTimeout(rebuild, 200)
    }
  })
}
const backendWatchers = []
for (const dir of ['src', 'packages']) {
  try {
    const w = watch(join(ROOT, dir), { recursive: true }, (_event, file) => {
      if (!file || !String(file).endsWith('.ts')) return
      if (String(file).includes('.aurabot-cache')) return
      clearTimeout(rebuildTimer)
      rebuildTimer = setTimeout(rebuild, 250)
      rebuildTimer.unref?.()
    })
    w.on?.('error', (error) => console.error('[dev] 后端监听出错：' + error.message))
    backendWatchers.push(w)
  } catch (error) {
    console.error(`[dev] 监听 ${dir} 失败：${error.message}`)
  }
}

async function stop() {
  for (const w of backendWatchers) {
    try {
      w.close()
    } catch {}
  }
  clearTimeout(rebuildTimer)
  try {
    await context.dispose()
  } catch {}
  writePidFile([])
  process.exit(0)
}

process.on('SIGINT', stop)
process.on('SIGTERM', stop)
