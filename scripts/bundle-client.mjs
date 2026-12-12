import { build, buildSync, context } from 'esbuild'
import { dirname, join } from 'node:path'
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
  const ctx = await context({
    ...baseOptions,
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
            onBuild?.(text.length)
          })
        },
      },
    ],
  })
  await ctx.watch()
  return ctx
}
