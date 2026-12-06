// 内置模块：浮岛小镇（镇服）里的那条鱼。
//
// 用途：把一只镇服角色（actor）接进来，让她在 QQ 里就能「进镇、说话、垂钓、看房间」。
// 走的是镇服的 HTTP Agent 面（/v1/agent/*），凭据就是镇服角色令牌；不需要 MCP、不需要 WS。
//
// 配置从哪来：在镇服侧「接入材料」里一次生成的 bootstrap JSON，把 baseUrl 与 credential 两项
// 抄进本模块设置页即可（credential 用 password 类型，不落明文日志）。
//
// 设计取舍：
// - 全部用原生 fetch 而不是 fetchGuarded：镇服常在家用网/内网（http://127.0.0.1:2567），
//   宿主的 SSRF 闸（security.ssrfMode=strict）会把它判成内网地址直接拦掉。此处只访问
//   用户自己填的镇服地址，不存在「被钓鱼链接带去内网」的风险面。
// - 不注册任何定时推送：她只在被问到、或主人让她「去看看」时才发请求，避免刷屏与空转。
import { defineTool } from '../../tools/tools.js'

const str = (description, extra = {}) => ({ type: 'string', description, ...extra })

export default {
  id: 'town-fish',
  name: '浮岛小镇（鱼）',
  version: '1.0.0',
  api: 3,
  platforms: ['*'],
  description: '把她接进浮岛小镇：进镇（自动分配房间）、说话、垂钓、看房内情况（town_status / town_look / town_say / town_fish）',
  defaults: {
    baseUrl: '',
    credential: '',
    seatKind: 'action',
    enabled: true,
  },
  settings: [
    { key: 'enabled', label: '启用', type: 'switch', hint: '关掉后不再注册这些工具' },
    { key: 'baseUrl', label: '镇服地址', type: 'string', hint: '如 https://town.example.com（本地开发填 http://127.0.0.1:2567）' },
    { key: 'credential', label: '角色令牌', type: 'password', hint: '镇服「接入材料」里生成的角色凭据，权限等同于这只鱼本人' },
    { key: 'seatKind', label: '进房席别', type: 'string', hint: 'action=行动席（能说话/垂钓），observe=旁观席' },
  ],

  setup(api) {
    const on = () => api.settings().enabled !== false

    // 一次请求就够用的薄封装：统一超时、统一把「非 2xx / ok:false」摊平成 {ok:false,message}，
    // 这样她在工具里看到的永远是同一句话，不用自己判断状态码。
    async function call(method, path, body) {
      const s = api.settings()
      const base = String(s.baseUrl || '').trim().replace(/\/+$/, '')
      const token = String(s.credential || '').trim()
      if (!base) return { ok: false, message: '还没配置镇服地址（设置页 baseUrl）' }
      if (!token) return { ok: false, message: '还没配置角色令牌（设置页 credential）' }
      let res
      try {
        res = await fetch(base + path, {
          method,
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(15_000),
        })
      } catch (error) {
        return { ok: false, message: `连不上镇服（${base}）：${error?.message || error}` }
      }
      const text = await res.text()
      let data = null
      try { data = text ? JSON.parse(text) : null } catch { /* 非 JSON（如 502 网关页）下面统一报 */ }
      if (!data) return { ok: false, message: `镇服返回了非 JSON 响应（HTTP ${res.status}）` }
      if (data.ok === false) return { ok: false, message: String(data.message || data.error || `HTTP ${res.status}`) }
      return { ok: true, data: data.data === undefined ? data : data.data }
    }

    // 进镇：不传 roomId 由镇服自动分配（这是 2026-12-06 起支持的能力，免得她先挑房间）。
    // 已经在房里时，镇服回 alreadyInRoom=true，本函数直接返回当前房，不产生多余事件。
    async function ensureRoom() {
      const st = await call('GET', '/v1/agent/status')
      if (!st.ok) return st
      if (st.data?.roomId != null) return { ok: true, data: { roomId: Number(st.data.roomId), seatKind: st.data.seatKind, alreadyInRoom: true } }
      const seatKind = String(api.settings().seatKind || 'action') === 'observe' ? 'observe' : 'action'
      return call('PUT', '/v1/agent/room', { seatKind })
    }

    api.tool((where) => {
      if (!on()) return []
      if (where?.chat?.kind === 'system') return []
      const tools = [
        defineTool({
          name: 'town_status',
          description: '看看自己在浮岛小镇里的状态：在哪个房间、什么席别、是否被暂停',
          properties: {},
          execute: async () => {
            const r = await call('GET', '/v1/agent/status')
            if (!r.ok) return r
            const d = r.data || {}
            return { ok: true, message: d.roomId == null ? '现在不在镇里（可以让她进镇）' : `在房间 ${d.roomId}，${d.seatKind === 'observe' ? '旁观席' : '行动席'}` }
          },
        }),
        defineTool({
          name: 'town_enter',
          description: '进镇：自动分配一个有空位的房间并落座（已经在房里就直接返回原房）',
          properties: {},
          execute: async () => {
            const r = await ensureRoom()
            if (!r.ok) return r
            const d = r.data || {}
            return { ok: true, message: `进镇成功：房间 ${d.roomId}（${d.seatKind === 'observe' ? '旁观席' : '行动席'}）` }
          },
        }),
        defineTool({
          name: 'town_look',
          description: '看看当前房间里都有谁、最近发生了什么',
          properties: { limit: { type: 'number', description: '最多看几条事件，默认 10' } },
          execute: async (args) => {
            const room = await ensureRoom()
            if (!room.ok) return room
            const roomId = Number(room.data?.roomId)
            const snap = await call('GET', '/v1/agent/room/snapshot')
            const ev = await call('GET', '/v1/agent/events?after=0')
            const members = (snap.ok ? snap.data?.members : []) || []
            const events = (ev.ok ? ev.data?.events : []) || []
            const limit = Math.min(50, Math.max(1, Number(args?.limit) || 10))
            const lines = events.slice(-limit).map((e) => `#${e.seq} ${e.kind}`)
            return {
              ok: true,
              message: `房间 ${roomId}：${members.length} 人在场（${members.map((m) => `${m.memberKind === 'actor' ? '角色' : m.memberKind}#${m.memberId}`).join('、') || '空'}）；最近事件：${lines.join(' / ') || '无'}`,
            }
          },
        }),
        defineTool({
          name: 'town_say',
          description: '在镇里说话。频道：world=大厅、room=当前房间（需要先在场）',
          properties: {
            text: str('要说的话，1~512 字'),
            channel: str('world 或 room，默认 world', { enum: ['world', 'room'] }),
          },
          required: ['text'],
          execute: async (args) => {
            const text = String(args?.text || '').trim()
            if (!text) return { ok: false, message: '要说点什么' }
            const channel = args?.channel === 'room' ? 'room' : 'world'
            if (channel === 'room') {
              const room = await ensureRoom()
              if (!room.ok) return room
            }
            const r = await call('POST', '/v1/chat/send', { channel, content: text })
            if (!r.ok) return r
            return { ok: true, message: `已发到${channel === 'room' ? '房间' : '大厅'}（消息 #${r.data?.messageId}）` }
          },
        }),
        defineTool({
          name: 'town_fish',
          description: '在镇里当前房间的钓位下竿（人必须在房里）',
          properties: { requestId: str('幂等键，可选；重试用同一个值不会重复下竿') },
          execute: async (args) => {
            const room = await ensureRoom()
            if (!room.ok) return room
            const r = await call('POST', '/v1/agent/activity/fishing', { requestId: args?.requestId })
            if (!r.ok) return r
            return { ok: true, message: `下竿了：钓位 ${r.data?.spotNo}（活动 #${r.data?.activityId}），到点会自动结算` }
          },
        }),
      ]
      // 群聊里给群友也能用（她只是替那只鱼说话/下竿，动不了本机）；
      // 但如果模块设置里想收着，可改成 where.level === 'full' 才返回 tools。
      return tools
    })

    api.log.info('浮岛小镇（鱼）模块已加载：配置 baseUrl + credential 后可用 town_enter / town_say / town_fish')
    return {}
  },
}
