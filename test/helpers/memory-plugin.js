import { apply } from '../../packages/modules/memory/index.ts'
import { dataDir } from '../../src/core/store/index.ts'
import { hostCtx } from './chat-facade.js'
import { testDatabase } from './database.js'

export async function installMemory(
  t,
  {
    cfg,
    hub = {},
    dsh,
    log,
    route = () => {},
    tool = () => {},
    on = () => {},
    append = () => {},
    setInterval = () => {},
  },
) {
  const chain = {
    alias() {
      return this
    },
    description() {
      return this
    },
    action() {
      return this
    },
  }
  return apply(
    {
      ...hostCtx({ hub }),
      database: await testDatabase(t),
      dataDir,
      config: {},
      root: { config: cfg, read: () => cfg },
      logger: log,
      harness: dsh,
      tool,
      on,
      setInterval,
      prompt: { section() {}, context() {}, append },
      provide() {},
      private: () => ({ command: () => chain, middleware() {} }),
      server: {
        get: route,
        post: route,
        body: async (req) => req.body || {},
        query: (req) => req.query || {},
      },
    },
    {},
  )
}
