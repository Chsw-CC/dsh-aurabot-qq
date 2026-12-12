import { bundleClientSync } from '../../scripts/bundle-client.mjs'
import { Script } from 'node:vm'

// The panel runs in a browser. Node's isolated VM does not install web codecs.
export class PanelScript extends Script {
  runInNewContext(env, options) {
    env.TextDecoder ??= TextDecoder
    env.TextEncoder ??= TextEncoder
    return super.runInNewContext(env, options)
  }
}

const FACTORY_END = '    return module.exports'

let cache = null

export function clientBundleText() {
  if (cache === null) cache = bundleClientSync()
  return cache
}

export function injectExports(source, expression) {
  if (!source.includes(FACTORY_END)) throw new Error('bundle 结构变了：factory 末尾锚点找不到')
  return source.replace(
    FACTORY_END,
    `    Object.assign(module.exports, ${expression})\n${FACTORY_END}`,
  )
}
