import React, { useEffect, useMemo, useRef, useState } from '../../core/ui/react.ts'
import { panelGet } from '../../core/api/api.ts'
import { platformLabel } from '../../core/ui/bot-account.ts'
import { messageFeedLimit, type FeedMessage } from '../../../src/types/core/feed-message.ts'
import { PluginPageFrame } from './PluginPageFrame.tsx'
import { feedRow } from '../../../packages/adapters/sandbox/web/feed-row.ts'
import styles from './message-feed.css'

const pageSize = 50
const account = (m: FeedMessage) => JSON.stringify([m.platform, m.botId, m.selfId])
const conversation = (m: FeedMessage) => JSON.stringify([account(m), m.type, m.room])
const botLabel = (m: FeedMessage) => platformLabel(m.platform) + ' · ' + (m.selfId || m.botId)
const roomLabel = (m: FeedMessage) =>
  (m.type === 'private' ? '私聊 ' : m.type === 'group' ? '群聊 ' : '频道 ') +
  (m.name && m.name !== m.room ? m.name + ' · ' : '') + m.room
const sandbox = 'sandbox'

export function MessageFeed({ sandboxPage, startSandbox, appearance, systemDark, extraThemes }) {
  const [rows, setRows] = useState([] as FeedMessage[])
  const [error, setError] = useState('')
  const [paused, setPaused] = useState(false)
  const [page, setPage] = useState(0)
  const [bot, setBot] = useState(startSandbox && sandboxPage?.url ? sandbox : '')
  const inSandbox = bot === sandbox && Boolean(sandboxPage?.url)
  useEffect(() => {
    if (startSandbox && sandboxPage?.url) setBot(sandbox)
    else if (!sandboxPage?.url) setBot(prev => prev === sandbox ? '' : prev)
  }, [startSandbox, sandboxPage?.url])
  const [room, setRoom] = useState('')
  const [search, setSearch] = useState('')
  const cursor = useRef({ epoch: '', seq: 0 })
  const log = useRef(null)

  useEffect(() => {
    if (paused || inSandbox) return
    const registry = new Set<AbortController>()
    let timer: ReturnType<typeof setTimeout>
    let stopped = false
    async function refresh() {
      clearTimeout(timer)
      if (document.hidden || registry.size) return
      const { epoch, seq } = cursor.current
      const result = await panelGet('/panel/messages?epoch=' + epoch + '&after=' + seq, { registry })
      if (stopped) return
      if (result.ok && Array.isArray(result.rows)) {
        cursor.current = { epoch: result.epoch, seq: result.seq }
        if (result.reset || result.rows.length)
          setRows((prev) => result.reset ? result.rows : prev.concat(result.rows).slice(-messageFeedLimit))
        setError('')
      } else {
        if (result.code === 'AUTH' || result.code === 'DISABLED') {
          cursor.current = { epoch: '', seq: 0 }
          setRows([])
        }
        setError(result.message || '无法读取消息')
      }
      if (!document.hidden) timer = setTimeout(refresh, result.ok ? 1500 : 6000)
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    return () => {
      stopped = true
      clearTimeout(timer)
      registry.forEach((controller) => controller.abort())
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [paused, inSandbox])

  const { bots, rooms, matches } = useMemo(() => {
    const bots = new Map<string, string>()
    const rooms = new Map<string, string>()
    const query = search.trim().toLowerCase()
    const matches = rows.filter((m: FeedMessage) => {
      const simulated = sandboxPage?.url && m.platform === 'sandbox'
      const id = simulated ? sandbox : account(m)
      if (!simulated) bots.set(id, botLabel(m))
      if (bot && id !== bot) return false
      const key = conversation(m)
      if (m.name || !rooms.has(key)) rooms.set(key, roomLabel(m) + (bot ? '' : ' · ' + botLabel(m)))
      if (room && key !== room) return false
      return !query || [m.text, m.sender, m.userId, m.room, m.name].some((s) => s.toLowerCase().includes(query))
    })
    return { bots, rooms, matches }
  }, [rows, bot, room, search, sandboxPage?.url])

  const end = matches.length - page * pageSize
  const visible = matches.slice(Math.max(0, end - pageSize), end)
  const last = visible.at(-1)?.seq
  React.useLayoutEffect(() => {
    const el = log.current
    if (el && (!paused || page > 0)) el.scrollTop = el.scrollHeight
  }, [last, bot, room, search, page, paused])

  function turn(next: number) {
    setPaused(next > 0)
    setPage(next)
  }

  return (
    <section className="ab-feed">
      <style>{styles}</style>
      <div className="ab-feed-tools">
        <select aria-label="机器人" value={bot} onChange={(e) => {
          setBot(e.target.value)
          setRoom('')
          turn(0)
        }}>
          <option value="">全部机器人</option>
          {sandboxPage?.url && <option value={sandbox}>聊天沙盒</option>}
          {bot && !inSandbox && !bots.has(bot) && <option value={bot}>所选机器人暂无消息</option>}
          {[...bots].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        {!inSandbox && <>
        <select aria-label="会话" value={room} onChange={(e) => { setRoom(e.target.value); turn(0) }}>
          <option value="">全部会话</option>
          {room && !rooms.has(room) && <option value={room}>所选会话暂无消息</option>}
          {[...rooms].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <input type="search" placeholder="搜索消息或发送者" aria-label="搜索消息或发送者"
          value={search} onChange={(e) => { setSearch(e.target.value); turn(0) }} />
        <button className="ab-btn" onClick={() => paused ? turn(0) : setPaused(true)}>
          {paused ? '回到实时' : '暂停刷新'}
        </button>
        </>}
      </div>
      {inSandbox ? <PluginPageFrame page={sandboxPage} appearance={appearance} systemDark={systemDark} extraThemes={extraThemes} /> : <>
      {error && <div role="alert">{error}</div>}
      <div className="ab-feed-log" ref={log} onScroll={(e) => {
        const el = e.currentTarget
        if (!paused && el.scrollHeight - el.clientHeight - el.scrollTop > 60) setPaused(true)
      }}>
        {!visible.length && !error && <div className="ab-feed-empty">
          {rows.length ? '没有匹配的消息' : '等待机器人收发消息'}
        </div>}
        {visible.map((m: FeedMessage) => (
          <React.Fragment key={m.seq}>
            {feedRow(React.createElement, {
              ...m, account: !bot ? botLabel(m) : '', room: !room ? roomLabel(m) : '',
            }, m.text)}
          </React.Fragment>
        ))}
      </div>
      <footer>
        <span>{paused ? '已暂停' : error ? '连接异常' : '实时'} · 仅在内存保留最近 {messageFeedLimit} 条预览</span>
        <button className="ab-btn" disabled={end <= pageSize} onClick={() => turn(page + 1)}>更早</button>
        <span>{matches.length ? Math.max(1, end - pageSize + 1) + '–' + end : '0'} / {matches.length}</span>
        <button className="ab-btn" disabled={!page} onClick={() => turn(page - 1)}>较新</button>
      </footer>
      </>}
    </section>
  )
}
