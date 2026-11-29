import { RegistrationConflict } from '../conflict.ts'
import { defineTool } from '../../../tools/index.ts'
import type { ModuleRecord } from '../loader.ts'
import type { AurabotConfig } from '../../config/shape/defaults.ts'

export function createContributions(
  live: ReadonlyMap<string, ModuleRecord>,
  getConfig: () => AurabotConfig,
  onConflict: (rec: ModuleRecord, error: RegistrationConflict) => void,
  note: (key: string, label: string, error: unknown) => void,
) {
  // 工厂可按会话返回不同工具；记录实际提供过的名字，卸载实例时自动释放。
  const claims = new WeakMap<ModuleRecord, Map<unknown, Set<string>>>()
  function claim(rec: ModuleRecord, builder: unknown, name: string) {
    let entries = claims.get(rec)
    if (!entries) claims.set(rec, entries = new Map())
    for (const other of live.values()) {
      for (const [factory, names] of claims.get(other) ?? []) {
        if ((other === rec && factory === builder) || !other.tools.includes(factory) || !names.has(name)) continue
        throw new RegistrationConflict('AI 工具', name, other.key, rec.key)
      }
    }
    if (!entries.has(builder)) entries.set(builder, new Set())
    entries.get(builder)!.add(name)
  }
  function registeredToolNames(rec: ModuleRecord, builder): ReadonlySet<string> | undefined {
    return claims.get(rec)?.get(builder)
  }

  function validateTools(rec: ModuleRecord) {
    for (const builder of rec.tools) {
      if (builder.declaredNames) {
        for (const name of builder.declaredNames) claim(rec, builder, name)
        continue
      }
      for (const kind of ['private', 'group']) {
        const target = { platform: (Array.isArray(rec.def.platforms) && rec.def.platforms.find(p => p !== '*')) || 'sandbox', botId: 'sandbox-bot', type: kind, id: '0' }
        let tools
        try {
          tools = typeof builder === 'function' ? builder({ chat: { chatId: kind + ':0', kind, userId: '0' }, level: 'full', target, sessionId: '', images: [], actors: [] }) : builder
        } catch { continue }
        const seen = new Set<string>()
        for (const tool of [].concat(tools || [])) {
          if (!tool?.name) continue
          if (seen.has(tool.name)) throw new RegistrationConflict('AI 工具', tool.name, rec.key, rec.key)
          seen.add(tool.name)
          claim(rec, builder, tool.name)
        }
      }
    }
  }
  function buildTools(where, sessionNative = false) {
    const out = []
    const owners = new Map<string, ModuleRecord>()
    records: for (const rec of live.values()) {
      const platform = where.target?.platform
      const platforms = Array.isArray(rec.def.platforms)
        ? rec.def.platforms
        : rec.source === 'user' || !sessionNative
          ? ['*']
          : []
      if (platform && !platforms.includes('*') && !platforms.includes(platform)) continue
      for (const b of rec.tools) {
        let r
        try {
          r = typeof b === 'function' ? b(where) : b
        } catch (error) {
          note(rec.key, '生成工具', error)
          continue
        }
        for (const t of [].concat(r || [])) {
          if (!t || !t.name) continue
          try {
            const existing = owners.get(t.name)
            if (existing && live.has(existing.key)) throw new RegistrationConflict('AI 工具', t.name, existing.key, rec.key)
            claim(rec, b, t.name)
          } catch (error) {
            if (!(error instanceof RegistrationConflict)) throw error
            const order = [...live.keys()]
            const other = live.get(error.owner)
            if (other && order.indexOf(other.key) > order.indexOf(rec.key)) {
              onConflict(other, new RegistrationConflict('AI 工具', t.name, rec.key, other.key))
              claim(rec, b, t.name)
            } else {
              onConflict(rec, error)
              continue records
            }
          }
          owners.set(t.name, rec)
          const tool = t.output || typeof t.execute !== 'function'
            ? t
            : defineTool({
                ...t,
                properties: t.parameters?.properties ?? t.properties,
                required: t.parameters?.required ?? t.required,
              })
          out.push({ rec, tool })
        }
      }
    }
    return out.filter(entry => live.get(entry.rec.key) === entry.rec).map(entry => entry.tool)
  }
  function contextFor(args) {
    const parts = []
    for (const rec of live.values()) {
      for (const fn of rec.contexts) {
        try {
          const t = fn(args)
          if (t) parts.push(String(t))
        } catch (error) {}
      }
    }
    return parts.join('\n\n')
  }
  function rules(kind) {
    const out = []
    for (const rec of live.values()) {
      for (const fn of rec.rules) {
        try {
          const t = typeof fn === 'function' ? fn(kind, getConfig()) : fn
          for (const line of [].concat(t || [])) if (line) out.push(String(line))
        } catch (error) {}
      }
    }
    return out
  }
  const dshTools = () =>
    [...live.values()].flatMap((r) =>
      r.dshTools.map((t) => ({ ...t, module: r.moduleId, instance: r.instance })),
    )
  return { registeredToolNames, validateTools, buildTools, contextFor, rules, dshTools }
}
