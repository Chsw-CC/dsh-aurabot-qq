// 使用 DeepSeek Harness 内置 Node 运行时执行构建、检查、测试等项目脚本。
// 若当前安装不含内置 Node/Electron，自动回退到宿主机 Node 并给出提示。
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { formatRuntimeLabel, resolveHarnessRuntime } from './resolve-harness.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)

function runNode(runtime, args) {
  const result = spawnSync(runtime.nodeExec, args, {
    cwd: ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      ...runtime.env,
      AURABOT_DSH_NODE_ACTIVE: '1',
    },
  })
  if (result.error) {
    console.error('[runtime] 启动 Node 失败：', result.error.message)
    process.exit(1)
  }
  return result.status ?? 0
}

const runtime = await resolveHarnessRuntime({ requireHarness: false })
if (process.env.AURABOT_DSH_NODE_ACTIVE !== '1') {
  console.log(`[runtime] ${formatRuntimeLabel(runtime)}`)
}

if (argv[0] === '--check') {
  const tscBin = join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')
  for (const args of [
    [tscBin, '-p', 'tsconfig.json', '--noEmit'],
    [tscBin, '-p', 'tsconfig.client.json', '--noEmit'],
    [join(ROOT, 'scripts', 'check-lifecycle.mjs')],
  ]) {
    const code = runNode(runtime, args)
    if (code !== 0) process.exit(code)
  }
  process.exit(0)
}

if (argv[0] === '--test') {
  const extra = argv.slice(1)
  const hasTargets = extra.some(arg => !arg.startsWith('-'))
  const testArgs = [
    '--import',
    './scripts/ts-resolution.mjs',
    '--test',
    ...(hasTargets ? extra : ['test/**/*.test.js', ...extra]),
  ]
  process.exit(runNode(runtime, testArgs))
}

if (!argv.length) {
  console.error('[runtime] 用法：node scripts/with-dsh-node.mjs [--check | --test | <script.mjs> ...args]')
  process.exit(1)
}

process.exit(runNode(runtime, argv))
