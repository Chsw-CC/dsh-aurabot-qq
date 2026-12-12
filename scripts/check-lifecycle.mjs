import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const MODULES = join(ROOT, 'packages')

const SKIP = new Set(['API.md'])

const RULES = [
  { re: /(^|[^.\w])setInterval\s*\(/m, hint: '裸 setInterval：改用 ctx.setInterval' },
  { re: /process\.on\s*\(/m, hint: '裸 process.on：改用 ctx.on / ctx.effect' },
]

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(js|mjs|ts)$/.test(entry) && !entry.endsWith('.d.ts') && !SKIP.has(entry))
      out.push(full)
  }
  return out
}

let count = 0
for (const file of walk(MODULES)) {
  const code = readFileSync(file, 'utf8')
  const rel = relative(ROOT, file).replace(/\\/g, '/')
  const lines = code.split('\n')
  lines.forEach((line, i) => {
    if (/^\s*(\/\/|\*)/.test(line)) return

    if (/\/\/\s*lifecycle-safe:\s*\S/.test(lines[i - 1] || '')) return
    for (const rule of RULES) {
      if (rule.re.test(line)) {
        count++
        console.log(`${rel}:${i + 1}  ${rule.hint}`)
      }
    }
  })
}

if (count) {
  console.log(`\n[lifecycle] ${count} 处需要改（只报告，不阻塞构建）`)
} else {
  console.log('[lifecycle] 没有裸定时器 / 进程监听')
}
