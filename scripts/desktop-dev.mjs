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

export async function desktopHarness(configure) {
  const cache = join(process.env.LOCALAPPDATA || join(homedir(), 'AppData/Local'), 'AuraBot', 'dev-harness.json')
  let saved
  try { saved = harnessAt(JSON.parse(readFileSync(cache, 'utf8')).bin) } catch { /* First launch. */ }
  const override = harnessAt(process.env.DSH_BIN)
  if (saved && !configure && (!process.env.DSH_BIN || override?.bin === saved.bin)) {
    console.log(`[AuraBot] Harness ${saved.version} · ${saved.bin}（重新选择：start-dev.bat --configure）`)
    return saved.bin
  }
  let found = override || saved
  const paths = [process.env.DSH_HOME, join(homedir(), 'AppData/Local/Programs'), 'D:/software_apps/DeepSeekharness/dsh', ...(process.env.PATH || '').split(delimiter)]
  for (const path of paths) {
    if (found) break
    if (path) found = harnessAt(basename(path) === '.bin' ? dirname(dirname(path)) : path)
  }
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
