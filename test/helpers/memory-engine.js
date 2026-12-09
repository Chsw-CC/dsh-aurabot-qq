import { dataDir } from '../../src/core/store/index.ts'
import { createMemoryStore as createEngine } from '../../packages/modules/memory/engine/index.ts'
import { readMemoryState, writeMemoryState } from './memory-state.js'
export * from '../../packages/modules/memory/engine/index.ts'

export function createMemoryStore(options) {
  const dir = options.directory ?? dataDir()
  const load = () => readMemoryState(dir)
  return createEngine({
    storage: { load, snapshot: load, save: (state) => writeMemoryState(dir, state), close() {} },
    ...options,
  })
}
