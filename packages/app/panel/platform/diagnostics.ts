import { ownerRoom } from '../../../../src/core/config/owners.ts'

const READY = new Set(['online'])

export function registerDiagnostics({ http, getConfig, connections, mods, hub }) {
  const { route, readBody } = http
  const moduleOf = (instance: string) => String(instance || '').split('@')[0]

  function connectionProblem() {
    if (!getConfig().enabled) return '总开关关着，打开后才会连'
    const rows = connections()
    if (!rows.length) return '还没接入任何机器人：在「机器人」页选平台接入'
    if (rows.some((row) => READY.has(row.status))) return ''
    const failed = rows.find((row) => row.reason)
    return failed ? `${failed.platform || failed.instance}：${failed.reason}` : '机器人还在连接中'
  }

  route('/diagnose', async () => {
    const items = connections().map((row) => ({
      id: row.instance || `${row.platform}:${row.id}`,
      label: `${row.platform || '未知平台'}${row.selfId ? ' · ' + row.selfId : ''}`,
      ok: READY.has(row.status),
      detail: row.reason || row.status,
      hint: READY.has(row.status) ? '' : '检查适配器配置，或点「重新连接」',
    }))
    const problem = connectionProblem()
    return { ok: !problem && items.every((item) => item.ok), items, problem }
  })

  route('/bots/reconnect', async (req) => {
    if (req.method !== 'POST') return { ok: false, message: '请使用 POST' }
    if (!getConfig().enabled) return { ok: false, message: connectionProblem() }
    const { instance } = await readBody(req)
    const known = instance ? [instance] : connections().map((row) => row.instance)
    const adapters = mods.adapterCatalog.list().map((row) => row.id).filter((id) => getConfig().modules?.[id]?.enabled !== false)
    const ids = [...new Set<string>((known.length ? known : adapters).map((value) => moduleOf(String(value))).filter(Boolean))]
    if (!ids.length) return { ok: false, message: connectionProblem() }
    for (const id of ids) {
      if (getConfig().modules?.[id]?.enabled === false) continue
      await mods.reload(id)
    }
    const ready = () => connections().some((row) => ids.includes(moduleOf(row.instance)) && READY.has(row.status))
    for (let i = 0; i < 16 && !ready(); i++) await new Promise((resolve) => setTimeout(resolve, 500))
    return ready() ? { ok: true, message: '连上了' } : { ok: false, message: '没连上：' + (connectionProblem() || '机器人还在连接中') }
  })

  route('/test-send', async () => {
    if (!getConfig().enabled) return { ok: false, message: '先打开总开关' }
    const r = await hub.sendText(ownerRoom(getConfig()), '【Aurabot 自测】大肥鱼到此一游～')
    return r ? { ok: true, message: '发给主人了，去看看' } : { ok: false, message: '没发出去（看日志）' }
  })

  route('/sessions/reset', async () => {
    const n = hub.resetSessions()
    return { ok: true, message: n ? `归档了 ${n} 个会话，下一条消息起她会重新开始` : '本来就没有会话' }
  })
  return { connectionProblem }
}
