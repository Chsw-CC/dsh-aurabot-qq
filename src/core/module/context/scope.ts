/** One plugin instance, including all of its platform and session views. */
export function createPluginScope(lifetime: AbortSignal) {
  return Object.freeze({
    get isActive() { return !lifetime.aborted },
    async run<T>(work: (signal: AbortSignal) => T | PromiseLike<T>, cancellation?: AbortSignal): Promise<T> {
      const signal = cancellation && cancellation !== lifetime
        ? AbortSignal.any([lifetime, cancellation])
        : lifetime
      signal.throwIfAborted()
      const result = await work(signal)
      signal.throwIfAborted()
      return result
    },
  })
}
