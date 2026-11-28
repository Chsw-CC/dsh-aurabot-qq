import { onlineOwnerTargets } from '../../../../src/core/bot/owner-targets.ts'
import { isOwnerOf } from '../../../../src/core/config/owners.ts'
import { reallySent } from '../../../../src/core/message/receipt.ts'
import { roomKey } from '../../../../src/core/bot/room.ts'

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

  route('/test-send', async req => {
    if (req.method !== 'POST') return { ok: false, message: '请使用 POST' }
    const { target } = await readBody(req)
    const cfg = getConfig()
    if (!cfg.enabled) return { ok: false, message: '先打开总开关' }
    if (cfg.debug) return { ok: false, message: '调试模式下不会发送自测消息' }
    const accounts = connections()
    const destination = onlineOwnerTargets(cfg.owners, accounts).find(row => target?.type === 'private' &&
      row.platform === target.platform && row.botId === target.botId && row.id === target.id)
    if (!destination) return { ok: false, message: '请选择在线机器人已绑定的主人私聊' }
    const selfId = accounts.find(row => row.platform === destination.platform && row.id === destination.botId)?.selfId
    const isCurrent = () => {
      const current = getConfig()
      const account = connections().find(row => row.platform === destination.platform && row.id === destination.botId)
      return current.enabled && !current.debug && account?.selfId === selfId && account?.status === 'online' &&
        isOwnerOf(current, destination.id, destination.platform, destination.botId)
    }
    const sent = await hub.sendText(roomKey(destination), '【AuraBot 自测】这条消息来自你选中的机器人。',
      undefined, undefined, undefined, { isCurrent, queue: false })
    return reallySent(sent) ? { ok: true, message: '自测消息已发给 ' + destination.id } : { ok: false, message: '未确认消息送达，请查看日志' }
  })

  route('/sessions/reset', async () => {
    const n = hub.resetSessions()
    return { ok: true, message: n ? `归档了 ${n} 个会话，下一条消息起她会重新开始` : '本来就没有会话' }
  })
  return { connectionProblem }
}
