import type { ImageProvider } from '../../../packages/sdk/types/context.js'
import { Schema } from '../config/shape/schema.ts'

async function timed<T>(
  lifetime: AbortSignal,
  ms: number,
  work: (signal: AbortSignal) => Promise<T>,
) {
  const signal = AbortSignal.any([lifetime, AbortSignal.timeout(ms)])
  signal.throwIfAborted()
  let cancel: () => void
  const aborted = new Promise<never>((_, reject) => {
    cancel = () => reject(signal.reason)
    signal.addEventListener('abort', cancel, { once: true })
  })
  try {
    return await Promise.race([work(signal), aborted])
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

export function createImageProviders() {
  const providers = new Map<string, ImageProvider>()
  return {
    options: () =>
      Schema.union([
        Schema.const('openai').title('OpenAI 格式'),
        Schema.const('ark').title('火山方舟 · Seedream'),
        Schema.const('custom').title('自定义接口'),
        ...Array.from(providers, ([id, provider]) => Schema.const(id).title(provider.label)),
      ]),
    get: (id: string) => providers.get(id),
    async register(owner: string, provider: ImageProvider, lifetime: AbortSignal) {
      const id = 'plugin:' + owner
      const label = provider.label?.trim()
      const referenceLimit = provider.referenceLimit ?? 0
      if (
        !owner ||
        !label ||
        label.length > 80 ||
        !Number.isInteger(referenceLimit) ||
        referenceLimit < 0 ||
        referenceLimit > 8 ||
        typeof provider.generate !== 'function' ||
        typeof provider.probe !== 'function'
      )
        throw Error('无效的生图服务声明')
      if ((await timed(lifetime, 10000, (signal) => provider.probe(signal))) !== true)
        throw Error('生图服务连接失败：' + label)
      lifetime.throwIfAborted()
      if (providers.has(id)) throw Error('生图服务重复注册：' + id)
      const stop = new AbortController()
      const active = AbortSignal.any([lifetime, stop.signal])
      const entry: ImageProvider = {
        label,
        referenceLimit,
        probe: (signal) => provider.probe(signal),
        generate: (input) =>
          timed(AbortSignal.any([active, input.signal]), 180000, (signal) =>
            provider.generate({ ...input, signal }),
          ),
      }
      providers.set(id, entry)
      const dispose = () => {
        if (providers.get(id) === entry) providers.delete(id)
        stop.abort()
        lifetime.removeEventListener('abort', dispose)
      }
      lifetime.addEventListener('abort', dispose, { once: true })
      return dispose
    },
  }
}
export type ImageProviders = ReturnType<typeof createImageProviders>
