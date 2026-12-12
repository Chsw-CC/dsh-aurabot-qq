import { build, buildSync, context } from 'esbuild'
import { dirname, join, relative, resolve } from 'node:path'
import { statSync } from 'node:fs'
import { changedInputs } from '../src/core/support/log/dev-reload.ts'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PANEL_ID = 'dsh-aurabot-qq'

function wrap(code) {
  return `window.__ModuleLoader__.load({
  id: '${PANEL_ID}',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
${code}
    return module.exports
  },
})
`
}

const baseOptions = {
  entryPoints: [join(ROOT, 'client', 'index.ts')],
  bundle: true,
  loader: { '.css': 'text', '.worker.js': 'text' },
  write: false,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',

  external: ['react'],

  minify: false,
  minifyWhitespace: true,
  legalComments: 'none',

  charset: 'utf8',
  logLevel: 'silent',
}

export async function bundleClient(outFile) {
  const result = await build({ ...baseOptions, outfile: outFile })
  const text = result.outputFiles[0].text
  const { writeFile, mkdir } = await import('node:fs/promises')
  await mkdir(dirname(outFile), { recursive: true })
  await writeFile(outFile, wrap(text), 'utf8')
  return text.length
}

export function bundleClientSync() {
  const result = buildSync({ ...baseOptions, write: false })
  return wrap(result.outputFiles[0].text)
}

export async function watchClient(outFile, onBuild) {
  let previous
  const ctx = await context({
    ...baseOptions,
    absWorkingDir: ROOT,
    metafile: true,
    logLevel: 'warning',
    outfile: outFile,
    plugins: [
      {
        name: 'wrap-module-loader',
        setup(pluginBuild) {
          pluginBuild.onEnd(async (result) => {
            if (result.errors.length) return
            const text = result.outputFiles?.[0]?.text
            if (!text) return
            const { writeFile, mkdir } = await import('node:fs/promises')
            await mkdir(dirname(outFile), { recursive: true })
            await writeFile(outFile, wrap(text), 'utf8')
            // 只比较实际参与本次打包的输入，包括 packages 下的面板和 CSS。
            const inputs = new Map()
            for (const name of Object.keys(result.metafile.inputs)) {
              if (name.split('/').includes('node_modules')) continue
              const file = resolve(ROOT, name)
              const stat = statSync(file, { bigint: true, throwIfNoEntry: false })
              if (stat) inputs.set(relative(ROOT, file), `${stat.mtimeNs}:${stat.ctimeNs}:${stat.size}`)
            }
            onBuild?.(previous ? changedInputs(previous, inputs) : null)
            previous = inputs
          })
        },
      },
    ],
  })
  await ctx.watch()
  return ctx
}
