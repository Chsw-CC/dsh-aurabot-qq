import React from '../../core/ui/react.ts'
import { ownerChoices } from '../../core/ui/bot-account.ts'
import { confirmAction } from '../../core/ui/dialog.ts'
import { onlineOwnerTargets } from '../../../src/core/bot/owner-targets.ts'
import { useState, useEffect, Fragment } from '../../core/ui/react.ts'
import { get, post } from '../../core/api/api.ts'
import { LogLine } from '../../core/log.ts'
import { Btn, Card, Empty, Select } from '../../core/ui/ui.ts'
import { UsageSummary } from './usage.ts'
import { DebugChat } from '../system/system.ts'
import styles from './panel.css'
function UpdateNotes({ st }) {
  const [upd, setUpd] = useState(null)
  const [notes, setNotes] = useState(null)
  useEffect(() => {
    get('/update/check')
      .then(setUpd)
      .catch(() => {})
    let seen = null
    try {
      seen = localStorage.getItem('aurabot.seenVersion')
    } catch (e) {}
    if (seen && seen !== st.version) get('/changelog').then((r) => r.notes && setNotes(r.notes))
    // 第一次打开（新安装）不弹更新说明，直接记下当前版本
    else if (!seen) {
      try {
        localStorage.setItem('aurabot.seenVersion', st.version)
      } catch (e) {}
    }
  }, [st.version])
  const dismiss = () => {
    try {
      localStorage.setItem('aurabot.seenVersion', st.version)
    } catch (e) {}
    setNotes(null)
  }
  return (
    <Fragment>
      {notes ? (
        <div className="ab-note">
          <div className="ab-flex">
            <b>{'已更新到 v' + st.version}</b>
            <div className="ab-spacer" />
            <Btn small kind="ghost" onClick={dismiss}>
              知道了
            </Btn>
          </div>
          <div style={{ whiteSpace: 'pre-wrap', marginTop: 6 }}>{notes}</div>
        </div>
      ) : null}
      {upd ? (
        <div className={upd.newer ? 'ab-note' : 'ab-release-version'}>
          <b>{'当前 v' + upd.current}</b>
          {upd.latest ? ' · npm v' + upd.latest : ' · ' + upd.message}
          {upd.newer ? <div className="ab-small">新版本可在 DeepSeek Harness 的插件管理中更新。</div> : null}
        </div>
      ) : null}
    </Fragment>
  )
}

// 老用户升级后：根目录里攒下的记忆和会话还没认领给哪个人格。认领前所有人格照旧共用这一份
function ClaimBanner({ st, toast }) {
  const [id, setId] = useState(() =>
    (st.personas || []).some((p) => p.id === 'dafeiyu') ? 'dafeiyu' : (st.personas || [])[0]?.id || '',
  )
  const [done, setDone] = useState(false)
  if (done || !st.persona?.claimPending) return null
  const claim = async () => {
    const name = ((st.personas || []).find((p) => p.id === id) || {}).name || id
    if (
      !(await confirmAction(
        '把升级前的记忆和会话认领给「' +
          name +
          '」？之后其他人格从下一轮起用自己的记忆和会话（一开始是空的）。只能认领一次。',
      ))
    )
      return
    const r = await post('/persona/data-owner', { id })
    toast(r.message || (r.ok ? '认领好了' : '没认领成功'), r.ok ? 'ok' : 'err')
    if (r.ok) setDone(true)
  }
  return (
    <div className="ab-note warn">
      现在每个人格可以有自己的记忆和会话了。升级前攒下的记忆和会话属于哪个人格？认领之前，所有人格照旧共用这一份。
      <div className="ab-flex" style={{ marginTop: 6, alignItems: 'center' }}>
        <select
          className="ab-select"
          aria-label="认领给哪个人格"
          value={id}
          onChange={(e) => setId(e.target.value)}
          data-empty={(id ?? '') === '' || undefined}
        >
          {(st.personas || []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <Btn small kind="primary" onClick={claim}>
          认领
        </Btn>
      </div>
    </div>
  )
}

function Overview({ st, toast, go, openGuide }) {
  const cfg = st.config
  const s = st.stats || {}
  const accounts = (st.connections || []).filter((row) => row.instanceId !== 'sandbox')
  const connected = (st.connections || []).filter((row) => row.stage === 'connected')
  const targets = onlineOwnerTargets(cfg.owners || [], connected)
  const [recipient, setRecipient] = useState('')
  const [sending, setSending] = useState(false)
  const choices = ownerChoices(targets, connected)
  const destination = choices.some((option) => option.value === recipient) ? JSON.parse(recipient) : undefined
  const hasOwner = targets.length > 0
  const modelReady = Boolean(cfg.modelConfirmed || (cfg.model?.model && cfg.model.provider))
  const quick = (path) => async () => {
    if (!destination || sending) return
    setSending(true)
    try {
      const result = await post(path, { target: destination })
      toast(result.message || (result.ok ? '已发送' : '发送失败'), result.ok ? 'ok' : 'err')
    } catch (error) {
      toast(error.message || '发送失败', 'err')
    } finally {
      setSending(false)
    }
  }
  return (
    <div className="ab-grid">
      <style>{styles}</style>
      {(!modelReady || !accounts.length || !cfg.owners?.length) && (
        <Card
          title="开始使用"
          desc="配置平台登录，再绑定人格和主人账号。"
          right={
            <Btn kind="primary" onClick={() => (accounts.length ? go('bots') : openGuide())}>
              {accounts.length ? '添加或管理机器人' : '添加第一个机器人'}
            </Btn>
          }
        />
      )}
      <UpdateNotes st={st} />
      <ClaimBanner st={st} toast={toast} />
      {!cfg.enabled ? (
        <div className="ab-note warn">机器人总开关已关闭。平台账号已断开，聊天沙盒仍可使用。</div>
      ) : null}
      {cfg.enabled && cfg.debug ? (
        <div className="ab-note warn">
          现在是调试：她会照常思考回复，但既不发到聊天平台，也不写任何记忆和聊天流水 ——
          只出现在日志里。调试期间的对话不会被明天的记忆整理吸收，也不会影响正式上线后的她。
          <div className="ab-flex" style={{ marginTop: 6, alignItems: 'center' }}>
            <Btn
              small
              kind="primary"
              onClick={async () => {
                const r = await post('/debug/session')
                toast(r.message || (r.ok ? '好了' : '没建好'), r.ok ? 'ok' : 'err')
              }}
            >
              新建 / 打开调试会话
            </Btn>
            <span className="ab-muted ab-small">去左侧栏「Aurabot」工作区打开它，直接在输入框里跟她说话</span>
          </div>
        </div>
      ) : null}
      {cfg.enabled && cfg.debug ? (
        <Card
          title="调试对话"
          desc="在这里直接跟她说话：走她的人格和工具，但不经过聊天平台、不写记忆。和左侧栏那个调试会话是同一个会话。"
        >
          <DebugChat toast={toast} />
        </Card>
      ) : null}
      {st.outbox && st.outbox.count ? (
        <div className="ab-note warn">{`网关还没就绪：已有 ${st.outbox.count} 条消息排队，连接后会自动补发。`}</div>
      ) : null}
      <div className="ab-message-stats">
        <div className="ab-message-stat">
          <span>今天收到</span>
          <Counter value={s.received || 0} />
        </div>
        <div className="ab-message-stat">
          <span>今天发出</span>
          <Counter value={s.sent || 0} delay={80} />
          <dl className="ab-media-counts">
            {[
              ['语音', s.voice],
              ['表情包', s.stickers],
              ['图片', s.images],
              ['视频', s.videos],
            ].map(([label, count]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{count || 0}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <UsageSummary />
      <div className="ab-grid ab-g2">
        <Card title="ta现在" desc="心情会随聊天起伏，过一阵子慢慢回到平常。">
          <div className="ab-flex" style={{ marginBottom: 8 }}>
            <b>{st.mood.label}</b>
            <span className="ab-muted">{st.mood.value + ' / 100'}</span>
          </div>
          <div className="ab-mood">
            <i style={{ width: Math.max(4, st.mood.value) + '%' }} />
          </div>
          <div className="ab-kv" style={{ marginTop: 14 }}>
            <span>表情库</span>
            <span>{st.stickers.count + ' 张'}</span>
            <span>人格</span>
            <span>
              {(st.personas.find((p) => p.id === cfg.persona.current) || {}).name || cfg.persona.current}
            </span>
            <span>聊天会话</span>
            <span>
              {Object.keys(st.sessions || {}).filter((k) => !k.startsWith('system:')).length +
                ' 个（在侧栏「Aurabot」工作区里）'}
            </span>
          </div>
        </Card>
        <Card title="快捷操作">
          {!hasOwner ? (
            <div className="ab-grid">
              <p className="ab-muted">
                {!accounts.length
                  ? '暂未接入任何平台。先添加适配器并登录机器人。'
                  : !connected.length
                    ? '机器人当前离线。连接后即可发送。'
                    : '在机器人页面绑定主人后，即可发送自测消息。'}
              </p>
              <Btn small onClick={() => go('bots')}>
                前往机器人页面
              </Btn>
            </div>
          ) : (
            <div className="ab-flex">
              <Select
                ariaLabel="接收自测与主动消息的主人私聊"
                value={destination ? recipient : ''}
                onChange={setRecipient}
                placeholder="选择机器人和主人"
                options={choices}
              />
              <Btn
                kind="primary"
                disabled={!destination || sending || cfg.debug}
                onClick={quick('/test-send')}
              >
                给主人发一条自测
              </Btn>
              <Btn disabled={!destination || sending || cfg.debug} onClick={quick('/purpose/fire')}>
                让ta现在来找你
              </Btn>
            </div>
          )}
          <p className="ab-muted ab-small" style={{ marginTop: 12, marginBottom: 0 }}>
            想看ta和每个人聊了什么、调了什么工具：点 DSH
            侧栏「Aurabot」工作区里对应的会话，也可以直接在会话里插话。
          </p>
        </Card>
      </div>
      <RecentLogs go={go} />
    </div>
  )
}

function Counter({ value, delay = 0 }) {
  const [shown, show] = useState(value)
  useEffect(() => {
    if (!window.requestAnimationFrame || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      show(value)
      return
    }
    let frame = 0
    const start = performance.now() + delay
    const tick = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / 900))
      show(Math.round(value * (t === 1 ? 1 : 1 - 2 ** (-10 * t))))
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [value, delay])
  return <strong>{shown.toLocaleString()}</strong>
}

function RecentLogs({ go }) {
  const [items, setItems] = useState(null)
  useEffect(() => {
    let alive = true
    const load = () => get('/logs?limit=8&level=info').then((r) => alive && setItems(r.entries || []))
    load()
    const t = setInterval(load, 5000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [])
  return (
    <Card
      title="最近动态"
      right={
        <Btn kind="ghost" small onClick={() => go('logs')}>
          全部日志 →
        </Btn>
      }
    >
      {items === null ? (
        <Empty icon="⏳" text="加载中…" />
      ) : items.length === 0 ? (
        <Empty text="还没有动静" />
      ) : (
        <div className="ab-logs" style={{ maxHeight: 240 }}>
          {items
            .slice()
            .reverse()
            .map((e, i) => (
              <LogLine key={i} e={e} />
            ))}
        </div>
      )}
    </Card>
  )
}

export { Overview, UpdateNotes, ClaimBanner, RecentLogs }
