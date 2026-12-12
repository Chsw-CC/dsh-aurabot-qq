import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { stampOfTarget } from './loader.ts'

type Source = { dir: string; file: string; single?: boolean }

export function createImporter(...roots: string[]) {
  const prefixes = roots.map((root) => pathToFileURL(resolve(root) + sep).href)
  const inRoots = (url?: string) => prefixes.some((prefix) => url?.startsWith(prefix))
  const versions = new Map<string, string>()
  const host = randomUUID()
  let hooks: ReturnType<typeof registerHooks> | undefined
  let closed = false
  let pending = 0

  function enableResolution() {
    hooks ??= registerHooks({
      resolve(specifier, context, next) {
        if (!inRoots(context.parentURL)) return next(specifier, context)
        const parent = new URL(context.parentURL)
        const version = parent.searchParams.get('aurabot')
        const directory = versions.get(version)
        if (!directory) return next(specifier, context)
        if (specifier === '@aurabot/plugin-api') {
          const file = import.meta.url.endsWith('.ts') ? './public-api.ts' : './public-api.js'
          return next(new URL(file, import.meta.url).href, context)
        }
        if (specifier.startsWith('.') && specifier.endsWith('.js')) {
          const js = new URL(specifier, parent)
          const ts = new URL(js.href.slice(0, -3) + '.ts')
          if (!existsSync(fileURLToPath(js)) && existsSync(fileURLToPath(ts))) specifier = ts.href
        }
        const result = next(specifier, context)
        if (!result.url.startsWith(directory) || result.url.includes('/node_modules/'))
          return result
        const url = new URL(result.url)
        url.searchParams.set('aurabot', version)
        return { ...result, url: url.href }
      },
      load(url, context, next) {
        if (!inRoots(url) || !versions.has(new URL(url).searchParams.get('aurabot')))
          return next(url, context)
        const path = fileURLToPath(url)
        if (path.endsWith('.ts')) {
          return {
            format: 'module',
            shortCircuit: true,
            source: stripTypeScriptTypes(readFileSync(path, 'utf8'), { mode: 'transform' }),
          }
        }
        if (path.endsWith('.js')) {
          return { format: 'module', shortCircuit: true, source: readFileSync(path, 'utf8') }
        }
        return next(url, context)
      },
    })
  }

  async function importSource(source: Source) {
    enableResolution()
    const stamp = stampOfTarget(source)
    const directory = pathToFileURL(resolve(source.dir) + sep).href
    const version = host + ':' + directory + ':' + stamp
    versions.set(version, directory)
    const url = pathToFileURL(source.file)
    url.searchParams.set('aurabot', version)
    return { mod: await import(url.href), stamp }
  }

  function cleanup() {
    if (!closed || pending) return
    hooks?.deregister()
    versions.clear()
  }

  return {
    async load(source: Source) {
      if (closed) throw new Error('插件加载器已关闭')
      pending++
      try {
        return await importSource(source)
      } catch (error) {
        if (
          error instanceof ReferenceError &&
          /(?:^|\s)(module|exports|require) is not defined/.test(error.message)
        )
          throw new Error('插件只支持 ESM；请使用 import 与具名 export', { cause: error })
        throw error
      } finally {
        pending--
        cleanup()
      }
    },
    dispose() {
      closed = true
      cleanup()
    },
  }
}
