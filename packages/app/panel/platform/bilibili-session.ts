import { INSTANCE_RE } from '../../../../src/core/module/loader.ts'
import { pluginDataDir } from '../../../../src/core/store/index.ts'
import type { AurabotConfig } from '../../../../src/core/config/shape/defaults.ts'
import { sessionFile, writeSession } from '../../../adapters/bilibili/src/session.ts'

const adapterId = 'adapter-bilibili'

export function accountSessionFile(instance: string, uid: string) {
  if (instance && !INSTANCE_RE.test(instance)) throw Error('无效的哔哩哔哩实例名')
  return sessionFile(pluginDataDir(adapterId, instance), uid)
}

// 所有实例都成功写入缓存后，调用方才提交移除旧凭据的配置。
export function migrateBilibiliSessions(cfg: AurabotConfig): AurabotConfig {
  const old = cfg.ext?.[adapterId]
  if (!old) return cfg
  const migrate = (settings, instance: string) => {
    if (!settings || !Object.hasOwn(settings, 'cookie')) return settings
    const { cookie, ...rest } = settings
    if (cookie) {
      const file = accountSessionFile(instance, String(settings.selfId ?? old.selfId ?? ''))
      writeSession(file, cookie)
    }
    return rest
  }
  let base = migrate(old, '')
  if (Array.isArray(old.instances)) {
    const rows = old.instances.map(row => {
      if (!row?.config || !Object.hasOwn(row.config, 'cookie')) return row
      const instance = row.id ?? row.name
      if (!instance) throw Error('无法迁移缺少实例名的哔哩哔哩账号')
      return { ...row, config: migrate(row.config, instance) }
    })
    if (rows.some((row, i) => row !== old.instances[i])) base = { ...base, instances: rows }
  }
  return base === old ? cfg : { ...cfg, ext: { ...cfg.ext, [adapterId]: base } }
}
