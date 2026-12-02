import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

type RunPythonOptions = Partial<Record<'dir' | 'pythonBin' | 'code' | 'timeoutMs' | 'argv' | 'spawnFn', any>>

/** 子进程白名单 env：不带插件的任何敏感变量（API key / cookie / token 一律不继承）。 */
export function cleanEnv(base = process.env) {
  const keep = ['PATH', 'Path', 'SystemRoot', 'windir', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP']
  const out = { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }
  for (const k of keep) if (base[k]) out[k] = base[k]
  return out
}

const clip = (s, n) => { const t = String(s || ''); return t.length > n ? t.slice(0, n) + '…' : t }

/**
 * 跑一段 Python 脚本。
 * 脚本落 <dir>/scripts，产物/输出落 <dir>/out；超时击杀；敏感 env 不继承。
 * @param {object} o
 * @param {string} o.dir 模块数据目录（api.dataDir()）
 * @param {string} o.pythonBin 已探测的解释器
 * @param {string} o.code 脚本源码
 * @param {number} [o.timeoutMs]
 * @param {(bin:string, args:string[], opts:object)=>object} [o.spawnFn] 注入点（测试用）
 * @returns {{ok:boolean, stdout:string, stderr:string, file:string, ms:number, timedOut?:boolean, error?:string}}
 */
export function runPython({ dir, pythonBin, code, timeoutMs = 120000, argv = [], spawnFn = spawn } : RunPythonOptions = {}) {
  if (!pythonBin) return { ok: false, error: '没有可用的 Python（请在服务 → Python 检查解释器）' }
  if (typeof code !== 'string' || !code.trim()) return { ok: false, error: '脚本是空的' }
  if (code.length > 256 * 1024) return { ok: false, error: '脚本太大（>256KB）' }
  const started = Date.now()
  const file = join(dir, 'scripts', `py-${started}-${Math.floor(Math.random() * 1e6)}.py`)
  try { mkdirSync(join(dir, 'scripts'), { recursive: true }); mkdirSync(join(dir, 'out'), { recursive: true }); writeFileSync(file, code, 'utf8') } catch (error) {
    return { ok: false, error: `脚本写不了：${error?.message || error}` }
  }
  return new Promise((resolve) => {
    let child
    try {
      child = spawnFn(pythonBin, [file, ...argv], { cwd: join(dir, 'out'), env: cleanEnv(), windowsHide: true })
    } catch (error) {
      return resolve({ ok: false, error: `起不来：${error?.message || error}`, file, ms: Date.now() - started })
    }
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; try { child.kill('kill') } catch {} }, Math.max(200, timeoutMs))
    child.stdout?.on('data', (d) => { stdout += d })
    child.stderr?.on('data', (d) => { stderr += d })
    child.on('error', (error) => { clearTimeout(timer); resolve({ ok: false, error: String(error?.message || error), file, ms: Date.now() - started, stdout: clip(stdout, 8000), stderr: clip(stderr, 8000) }) })
    child.on('close', (exitCode) => {
      clearTimeout(timer)
      // 落一份输出（stdout 为主；产物约定写 out/ 目录，脚本自己负责）
      try { if (stdout.trim()) writeFileSync(join(dir, 'out', `out-${started}.txt`), stdout, 'utf8') } catch {}
      resolve({
        ok: !timedOut && exitCode === 0,
        timedOut,
        exitCode: exitCode ?? -1,
        stdout: clip(stdout, 8000),
        stderr: clip(stderr, 4000),
        file,
        ms: Date.now() - started,
        ...(timedOut ? { error: `脚本超时被杀（>${timeoutMs}ms，场景 19）` } : exitCode !== 0 ? { error: `退出码 ${exitCode}` } : {}),
      })
    })
  })
}
