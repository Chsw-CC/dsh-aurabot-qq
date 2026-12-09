import { API } from '../core/api/api.ts'

export function watchServiceHealth(setState, setBootstrap) {
  const controller = new AbortController()
  let revision = -1
  let retry: ReturnType<typeof setTimeout>
  async function read() {
    try {
      const response = await fetch(API + '/modules/service-health?after=' + revision, {
        signal: controller.signal,
        cache: 'no-store',
      })
      const result = await response.json()
      if (controller.signal.aborted) return
      if (!response.ok || !result.ok || !Number.isInteger(result.revision))
        throw Error('状态连接中断')
      revision = result.revision
      if (result.entries) {
        const merge = (current) =>
          current?.modules
            ? {
                ...current,
                modules: current.modules.map((mod) => ({
                  ...mod,
                  ...result.entries[mod.id],
                  ...(mod.instances && {
                    instances: mod.instances.map((instance) => ({
                      ...instance,
                      ...result.entries[instance.key],
                    })),
                  }),
                })),
              }
            : current
        setState(merge)
        setBootstrap(merge)
      }
      void read()
    } catch {
      if (!controller.signal.aborted) retry = setTimeout(read, 2000)
    }
  }
  void read()
  return () => {
    controller.abort()
    clearTimeout(retry)
  }
}
