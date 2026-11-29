import { redact } from '../../support/log/redact.ts'
import type { ModuleRecord } from '../loader.ts'

const sections = { browser: 'browser', voice: 'voice', asr: 'voice', imagegen: 'imageGen', video: 'video', song: 'song' }
export function serviceHealth(live: ReadonlyMap<string, ModuleRecord>, getConfig, changed = () => {}) {
  const probes = new WeakMap<ModuleRecord, { settings: string; status: string }>()
  const snapshot = (key: string) => {
    const id = live.get(key)?.moduleId ?? key
    const cfg = getConfig()
    return JSON.stringify([cfg[sections[id]], cfg.ext?.[id], cfg.local, cfg.ext?.['dsh-image']])
  }
  function state(id: string) {
    const rec = live.get(id)
    if (!Object.hasOwn(sections, id) && rec?.def?.kind !== 'service' && typeof rec?.exports?.testService !== 'function') return undefined
    const result = rec && probes.get(rec)
    if (result?.settings === snapshot(id)) {
      if (result.status !== 'ready') return result.status
      if (typeof rec.exports.serviceReady === 'function') {
        try { return rec.exports.serviceReady() ? 'ready' : 'failed' } catch { return 'failed' }
      }
      return 'ready'
    }
    if (typeof rec?.exports?.testService !== 'function' && typeof rec?.exports?.serviceReady === 'function') {
      try { return rec.exports.serviceReady() ? 'ready' : 'failed' } catch { return 'failed' }
    }
    return 'untested'
  }
  async function test(id: string, account) {
    const rec = live.get(id)
    if (typeof rec?.exports?.testService !== 'function') return { ok: false, message: '请先启用提供此服务的插件。' }
    const settings = snapshot(id)
    if (probes.get(rec)?.status === 'testing' && probes.get(rec)?.settings === settings) return { ok: false, message: '服务测试进行中。' }
    const probe = { settings, status: 'testing' }
    probes.set(rec, probe)
    changed()
    try {
      const result = await rec.exports.testService(account)
      if (result === false || result?.ok === false) throw Error(result?.message || '服务未就绪')
      if (live.get(id) !== rec || settings !== snapshot(id)) throw Error('配置已变化，请重新测试。')
      probe.status = 'ready'
      changed()
      return { ok: true, message: '服务测试通过。' }
    } catch (error) {
      probe.status = 'failed'
      changed()
      return { ok: false, message: redact(error instanceof Error ? error.message : String(error)).slice(0, 400) }
    }
  }
  return { state, test }
}
