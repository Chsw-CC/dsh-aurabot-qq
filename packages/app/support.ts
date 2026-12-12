import { existsSync, readFileSync, watch } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import net from 'node:net'
import { ROOT } from '../../src/core/support/util/root.ts'
import { dataDir, ensureDir } from '../../src/core/store/index.ts'

export function underTest() {
  if (process.env.NODE_TEST_CONTEXT) return true
  return process.argv.some((arg) => arg === '--test')
}

export function ensureDevBuild(log) {
  if (process.env.AURABOT_DEV !== '1' || process.env.AURABOT_DEV_WATCH === '0') return

  if (underTest()) return
  try {
    const devScript = join(ROOT, 'scripts', 'dev.mjs')
    const esbuildPkg = join(ROOT, 'node_modules', 'esbuild', 'package.json')
    if (!existsSync(devScript) || !existsSync(esbuildPkg)) return

    ensureDir(dataDir())
    const pidFile = dataDir('dev-build.pid')
    const compilerAlive = () => {
      try {
        const pids = readFileSync(pidFile, 'utf8').trim().split(/\s+/).filter(Boolean)
        if (!pids.length) return false
        return pids.every((pid) => {
          try {
            process.kill(Number(pid), 0)
            return true
          } catch {
            return false
          }
        })
      } catch {
        return false
      }
    }
    const startCompiler = () => {
      if (compilerAlive()) return
      try {
        const child = spawn(process.execPath, [devScript], {
          cwd: ROOT,
          stdio: 'ignore',
          detached: true,
          windowsHide: true,
        })
        child.on('error', (error) => log.warn('后台编译没起来：', error.message))
        child.unref()
      } catch (error) {
        log.warn('后台编译没起来：', error.message)
      }
    }
    startCompiler()

    if (!globalThis.__aurabotDevWatch) {
      try {
        globalThis.__aurabotDevWatch = watch(
          join(ROOT, 'client'),
          { recursive: true, persistent: false },
          () => startCompiler(),
        )
        globalThis.__aurabotDevWatch.on?.('error', () => {
          globalThis.__aurabotDevWatch = null
        })
      } catch (error) {
        log.warn('前端目录监听没起来：', error.message)
      }
    }
  } catch (error) {
    log.warn('后台编译没起来：', error.message)
  }
}

export function tcpOpen(port, host = '127.0.0.1', timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = new net.Socket()
    let done = false
    const finish = (value) => {
      if (done) return
      done = true
      try {
        socket.destroy()
      } catch (error) {}
      resolve(value)
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
    socket.connect(port, host)
  })
}
