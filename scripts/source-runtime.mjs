import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { ROOT, baseOptions, wrap } from './client-options.mjs'
import { resolveBuiltinImports } from './builtin-imports.mjs'

const roots = ['src', 'packages'].map((dir) => new URL('../' + dir + '/', import.meta.url).href)

async function buildClient() {
  const output = join(ROOT, 'dist', 'client.js')
  if (existsSync(output)) return
  const temporary = output + '.tmp-' + randomUUID()
  const { entryPoints, external, loader, format, platform, target, charset, legalComments } = baseOptions
  const args = [
    fileURLToPath(import.meta.resolve('esbuild-wasm/bin/esbuild')),
    ...entryPoints,
    '--bundle', '--minify-whitespace',
    '--format=' + format, '--platform=' + platform, '--target=' + target,
    '--charset=' + charset, '--legal-comments=' + legalComments,
    ...external.map((name) => '--external:' + name),
    ...Object.entries(loader).map(([ext, type]) => '--loader:' + ext + '=' + type),
  ]
  const { stdout } = await promisify(execFile)(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    windowsHide: true,
    timeout: 120000,
    maxBuffer: 32 * 1024 * 1024,
  })
  await mkdir(join(ROOT, 'dist'), { recursive: true })
  try {
    await writeFile(temporary, wrap(stdout), { flag: 'wx' })
    await rename(temporary, output)
  } finally {
    await rm(temporary, { force: true })
  }
}

export async function loadSource() {
  await buildClient()
  registerHooks({
    load(url, context, next) {
      if (!roots.some((root) => url.startsWith(root)) || !new URL(url).pathname.endsWith('.ts'))
        return next(url, context)
      const file = fileURLToPath(url)
      const code = stripTypeScriptTypes(readFileSync(file, 'utf8'))
      return {
        format: 'module',
        shortCircuit: true,
        source: resolveBuiltinImports(ROOT, file, code),
      }
    },
  })
  return import('../packages/app/index.ts')
}
