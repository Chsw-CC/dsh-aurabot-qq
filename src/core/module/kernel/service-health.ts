import { redact } from '../../support/log/redact.ts'
import type { ModuleRecord } from '../loader.ts'

const sections = { voice: 'voice', asr: 'voice', imagegen: 'imageGen', video: 'video', stickers: 'stickers', song: 'song' }
export function serviceHealth(live: ReadonlyMap<string, ModuleRecord>, getConfig) {
  const probes = new WeakMap<ModuleRecord, { settings: string; status: string }>()
  const snapshot = (key: string) => {
    const id = live.get(key)?.moduleId ?? key
    const cfg = getConfig()
    return JSON.stringify([cfg[sections[id]], cfg.ext?.[id], cfg.local, cfg.ext?.['dsh-image']])
  }
  function state(id: string) {
    const rec = live.get(id)
    if (!Object.hasOwn(sections, id) && rec?.def?.kind !== 'service' && typeof rec?.exports?.testService !== 'function') return undefined
    if (typeof rec?.exports?.serviceReady === 'function') {
      try { return rec.exports.serviceReady() ? 'ready' : 'failed' } catch { return 'failed' }
    }
    const result = rec && probes.get(rec)
    return result && result.settings === snapshot(id) ? result.status : 'untested'
  }
  async function test(id: string, account) {
    const rec = live.get(id)
    if (typeof rec?.exports?.testService !== 'function') return { ok: false, message: '请先启用提供此服务的插件。' }
    const settings = snapshot(id)
    if (state(id) === 'testing') return { ok: false, message: '服务测试进行中。' }
    const probe = { settings, status: 'testing' }
    probes.set(rec, probe)
    try {
      await rec.exports.testService(account)
      if (live.get(id) !== rec || settings !== snapshot(id)) throw Error('配置已变化，请重新测试。')
      probe.status = 'ready'
      return { ok: true, message: '服务测试通过。' }
    } catch (error) {
      probe.status = 'failed'
      return { ok: false, message: redact(error instanceof Error ? error.message : String(error)).slice(0, 400) }
    }
  }
  return { state, test }
}
