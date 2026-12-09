import { AsyncLocalStorage } from 'node:async_hooks'
import type { SessionLike } from '../../types/core/session.ts'
import type { PipelineRunner } from '../../types/plugin/pipeline.ts'

type Pending = { deliver(session: SessionLike): boolean; cancel(): void }
const listeners = new WeakMap<PipelineRunner, Map<string, Pending>>()
const keyOf = (s: SessionLike) =>
  JSON.stringify([s.platform, s.bot.id, s.bot.selfId, s.type, s.guildId, s.channelId, s.userId])

const commandLifetime = new AsyncLocalStorage<AbortSignal>()

export function withCommandLifetime<T>(signal: AbortSignal | undefined, action: () => T): T {
  if (!signal) return commandLifetime.exit(action)
  return commandLifetime.run(signal, action)
}

export function assertCommandActive() {
  commandLifetime.getStore()?.throwIfAborted()
}

const waiterStarted = new AsyncLocalStorage<() => void>()

export function runInteractiveCommand(action: () => unknown, report: (error: unknown) => void) {
  return new Promise<{ waiting: boolean; value?: unknown }>((resolve, reject) => {
    let waiting = false
    const release = () => {
      waiting = true
      resolve({ waiting })
    }
    waiterStarted.run(release, async () => {
      try {
        resolve({ waiting: false, value: await action() })
      } catch (error) {
        if (waiting) report(error)
        else reject(error)
      }
    })
  })
}

export function waitForMessage(
  runner: PipelineRunner,
  source: SessionLike,
  timeout: number,
  options: {
    signal?: AbortSignal
    accept?: (session: SessionLike) => boolean
  },
): Promise<SessionLike | null> {
  const lifetime = commandLifetime.getStore()
  const signal =
    lifetime && options.signal
      ? AbortSignal.any([lifetime, options.signal])
      : (lifetime ?? options.signal)
  if (signal?.aborted) return Promise.resolve(null)
  const key = keyOf(source)
  const entries = listeners.get(runner) ?? new Map<string, Pending>()
  listeners.set(runner, entries)
  entries.get(key)?.cancel()
  return new Promise((resolve) => {
    function finish(message: SessionLike | null) {
      entries.delete(key)
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      resolve(message)
    }
    const cancel = () => finish(null)
    const timer = setTimeout(cancel, Math.max(1, Math.min(timeout || 30000, 600000)))
    timer.unref()
    signal?.addEventListener('abort', cancel, { once: true })
    waiterStarted.getStore()?.()
    entries.set(key, {
      cancel,
      deliver(message) {
        if (message.bot !== source.bot || (options.accept && !options.accept(message))) return false
        finish(message)
        return true
      },
    })
  })
}

export function deliverMessage(runner: PipelineRunner, message: SessionLike) {
  const entries = listeners.get(runner)
  return !!(entries?.size && message.bot && entries.get(keyOf(message))?.deliver(message))
}
