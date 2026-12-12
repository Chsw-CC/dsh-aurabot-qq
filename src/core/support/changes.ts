import { watch } from 'node:fs'
import { resolve, sep } from 'node:path'

/** 目录级监听能跨过编辑器的临时文件 + rename 保存。校验计时器只负责漏报。 */
export function watchChanges(
  roots: string[],
  onChange: (files: Set<string> | null) => void | Promise<void>,
  warn: (message: string) => void,
) {
  const watchers = new Set<ReturnType<typeof watch>>()
  const files = new Set<string>()
  let timer: ReturnType<typeof setTimeout>
  let check: ReturnType<typeof setInterval>
  let unknown = false
  let closed = false
  let degraded = false
  function send(batch: Set<string> | null) {
    if (!closed)
      void Promise.resolve()
        .then(() => !closed && onChange(batch))
        .catch((error) => warn(String(error)))
  }
  function verify(ms: number) {
    clearInterval(check)
    check = setInterval(() => send(null), ms)
    check.unref()
  }
  function failed(error: Error) {
    if (closed) return
    warn(`文件监听异常，改为每 3 秒校验一次：${error.message}`)
    degraded = true
    verify(3000)
    send(null)
  }
  verify(30_000)
  for (const root of new Set(roots)) {
    try {
      const watcher = watch(root, { recursive: true, persistent: false }, (_, name) => {
        if (closed) return
        if (!name) unknown = true
        else {
          if (
            name
              .split(sep)
              .some((part) =>
                /^(?:node_modules|\.git|\.trash|\.aurabot-cache|\.clone-.*)$/.test(part),
              ) ||
            /(?:~|\.(?:tmp|swp|swo))$/.test(name)
          )
            return
          files.add(resolve(root, name))
        }
        clearTimeout(timer)
        timer = setTimeout(() => {
          const batch = unknown ? null : new Set(files)
          unknown = false
          files.clear()
          send(batch)
        }, 100)
        timer.unref()
      })
      watchers.add(watcher)
      watcher.once('error', (error) => {
        watcher.close()
        watchers.delete(watcher)
        failed(error)
      })
    } catch (error) {
      failed(error)
    }
  }
  return {
    get degraded() {
      return degraded
    },
    close() {
      closed = true
      clearInterval(check)
      clearTimeout(timer)
      for (const watcher of watchers) watcher.close()
      watchers.clear()
    },
  }
}
