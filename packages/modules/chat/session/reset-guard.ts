// All bot hubs attached to one Harness share this boundary. The reset waits for
// session creation and restoration to finish before it reads the ownership maps.
const hosts = new WeakMap<object, { paused: boolean; opening: Set<Promise<unknown>> }>()

function state(host: object) {
  let value = hosts.get(host)
  if (!value) {
    value = { paused: false, opening: new Set() }
    hosts.set(host, value)
  }
  return value
}

export async function openHarnessSession<T>(host: object, open: () => Promise<T>): Promise<T> {
  const sessions = state(host)
  if (sessions.paused) throw Error('AuraBot 正在重置数据，请稍后重试')
  const task = Promise.resolve().then(open)
  sessions.opening.add(task)
  try { return await task } finally { sessions.opening.delete(task) }
}

export async function pauseSessionOpening(host: object) {
  const sessions = state(host)
  sessions.paused = true
  await Promise.allSettled(sessions.opening)
}

export function resumeSessionOpening(host: object) {
  state(host).paused = false
}
