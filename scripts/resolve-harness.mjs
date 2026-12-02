import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'

// Accept the install directory, npm package directory or the actual CLI entry.
function harnessAt(input) {
  if (!input) return
  const path = resolve(input.trim().replace(/^"(.*)"$/, '$1'))
  const roots = basename(path).toLowerCase() === 'bin.js'
    ? [dirname(dirname(path))]
    : [path, join(path, 'node_modules/@deepseek-ai/dsh'), join(path, 'dsh/node_modules/@deepseek-ai/dsh')]
  for (const root of roots) {
    try {
      const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
      if (pkg.name !== '@deepseek-ai/dsh' || !pkg.bin?.dsh) continue
      const bin = realpathSync(join(root, pkg.bin.dsh))
      if (!statSync(bin).isFile() || (basename(path).toLowerCase() === 'bin.js' && realpathSync(path) !== bin)) continue
      return { bin, version: pkg.version }
    } catch { /* Try the next package layout. */ }
  }
}

export async function resolveHarness(configure) {
  const configDir = process.platform === 'win32'
    ? process.env.LOCALAPPDATA || join(homedir(), 'AppData/Local')
    : process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
  const cache = join(configDir, 'AuraBot', 'dev-harness.json')
  let saved
  try { saved = harnessAt(JSON.parse(readFileSync(cache, 'utf8')).bin) } catch {}
  const explicit = process.env.DSH_BIN
  if (explicit && !configure) {
    if (!statSync(explicit, { throwIfNoEntry: false })?.isFile()) throw Error('DSH_BIN 应指向 Harness 的 Node 入口文件')
    return resolve(explicit)
  }
  const candidates = [process.cwd(), process.env.DSH_HOME]
  for (const entry of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
    // Unix 全局 npm 可执行文件通常是符号链接，Windows npm 使用同目录的 shim。
    try { candidates.push(realpathSync(join(entry, 'dsh'))) } catch {}
    candidates.push(entry, join(entry, '../lib'), basename(entry) === '.bin' ? dirname(dirname(entry)) : undefined)
  }
  if (process.platform === 'win32') candidates.push(join(homedir(), 'AppData/Local/Programs'), 'D:/software_apps/DeepSeekharness/dsh')
  let found = harnessAt(explicit) || saved || candidates.map(harnessAt).find(Boolean)
  if (found && !configure) return found.bin
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('找不到可用的 Harness 安装。请设置 DSH_BIN 指向 @deepseek-ai/dsh/lib/bin.js，或在终端运行 pnpm dev --configure。')
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  const lines = terminal[Symbol.asyncIterator]()
  try {
    while (true) {
      if (found) console.log(`检测到 DeepSeek Harness ${found.version}\n  ${found.bin}`)
      process.stdout.write(found ? '回车确认，或输入其他 Harness 安装路径：' : '请输入 DeepSeek Harness 安装目录或 lib/bin.js 的路径：')
      const line = await lines.next()
      if (line.done) throw Error('已取消选择 Harness。')
      const input = line.value.trim()
      if (!input && found) {
        mkdirSync(dirname(cache), { recursive: true })
        writeFileSync(cache, JSON.stringify({ bin: found.bin }) + '\n', 'utf8')
        return found.bin
      }
      found = harnessAt(input)
      if (!found) console.log('没有找到有效的 @deepseek-ai/dsh 包和启动文件，请重新输入。')
    }
  } finally { terminal.close() }
}
