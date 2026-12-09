import React from '../../core/ui/react.ts'
import { isChannelId } from '../../../src/core/bot/id.ts'
import { useState, useEffect, useRef, Fragment } from '../../core/ui/react.ts'
import { clone, get, post } from '../../core/api/api.ts'
import { isChatId, ownerIds, pct, setPath } from '../../core/ui/format.ts'
import { modOn } from '../../core/nav.ts'
import { Btn, Card, Empty, Row, Seg, Select, Switch, cx } from '../../core/ui/ui.ts'
import { PersonMemoryReset } from '../../../packages/modules/memory/web/People.tsx'
import { InboundAccessPage } from './InboundAccess.tsx'
import { IdentityDirectoryPage } from './IdentityDirectory.tsx'
import styles from './panel.css'
function Access(props) {
  const [tab, setTab] = useState(() => {
    const value = window.location && new URL(window.location.href).searchParams.get('aurabotAccess')
    return ['blacklist', 'directory', 'people', 'groups'].includes(value) ? value : 'whitelist'
  })
  const selectTab = (next) => {
    const url = new URL(location.href)
    url.searchParams.set('aurabotAccess', next)
    history.replaceState(history.state, '', url)
    setTab(next)
  }
  return (
    <div className="ab-grid">
      <style>{styles}</style>
      <div className="ab-restrictions-nav">
        <Seg
          value={tab}
          onChange={selectTab}
          options={[
            { value: 'whitelist', label: '平台白名单' },
            { value: 'blacklist', label: '平台黑名单' },
            { value: 'directory', label: '平台权限' },
            { value: 'people', label: '私聊用户' },
            { value: 'groups', label: '群聊' },
          ]}
        />
      </div>
      {tab === 'directory' ? (
        <IdentityDirectoryPage />
      ) : tab === 'whitelist' || tab === 'blacklist' ? (
        <InboundAccessPage {...props} key={tab} blacklist={tab === 'blacklist'} />
      ) : tab === 'people' ? (
        <PrivatePermissions {...props} />
      ) : (
        <GroupPermissions {...props} />
      )}
    </div>
  )
}

function usePermissionSave(toast, reload) {
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const save = async (path, payload) => {
    if (pending.current) return false
    pending.current = true
    setBusy(true)
    try {
      const result = await post(path, payload)
      if (!result.ok) {
        toast(result.message || '保存权限失败', 'err')
        return false
      }
      if (path === '/permissions/subject' || result.changed) await reload()
      toast(result.message || '权限已保存', 'ok')
      return true
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const apply = (id, kind, changes) => save('/permissions/subject', { id, kind, changes })
  const applyMany = (ids) => save('/permissions/private-batch', { ids })
  return { busy, apply, applyMany }
}

function PrivatePermissions({ st, toast, reload }) {
  const [catalog, setCatalog] = useState(null)
  const [friendResult, setFriendResult] = useState({ account: '', rows: [] })
  const [friendAccount, setFriendAccount] = useState('')
  const [loadingFriends, setLoadingFriends] = useState(false)
  const friendRequest = useRef(0)
  const accounts = (st.connections || [])
    .filter((row) => row.status === 'online' && row.id)
    .map((row) => ({
      value: JSON.stringify([row.platform, row.id]),
      label: row.platform + ' · ' + (row.appId || row.selfId || row.id),
    }))
  const selectedAccount = accounts.some((row) => row.value === friendAccount)
    ? friendAccount
    : accounts.length === 1
      ? accounts[0].value
      : ''
  const friends = friendResult.account === selectedAccount ? friendResult.rows : []
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState('')
  const [quickId0, setQuickId] = useState('')
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchText, setBatchText] = useState('')
  const [permissionGroupsOpen, setPermissionGroupsOpen] = useState({ 功能: true })
  const { busy, apply, applyMany } = usePermissionSave(toast, reload)
  const modules = (st.modules || []).map(({ id, running, commands }) => [id, running, commands])
  const catalogVersion = JSON.stringify(modules)
  useEffect(() => {
    let active = true
    get('/permissions/catalog').then((r) => {
      if (active) setCatalog(r)
    })
    return () => {
      active = false
    }
  }, [catalogVersion])
  const loadFriends = async () => {
    if (!selectedAccount) return
    const [platform, botId] = JSON.parse(selectedAccount)
    const request = ++friendRequest.current
    setLoadingFriends(true)
    try {
      const r = await get('/permissions/friends?' + new URLSearchParams({ platform, botId }))
      if (request !== friendRequest.current) return
      if (r.ok) setFriendResult({ account: selectedAccount, rows: r.friends })
      else toast(r.message || '读取好友失败', 'err')
    } catch (error) {
      if (request === friendRequest.current) toast(error.message || '读取好友失败', 'err')
    } finally {
      if (request === friendRequest.current) setLoadingFriends(false)
    }
  }
  const cfg = st.config
  const owners = ownerIds(cfg)
  const privateAllow = (cfg.allow.private || []).map(String)
  const isOpen = (qq) => privateAllow.includes(String(qq))
  const saved = [
    cfg.allow.private,
    ...Object.values(cfg.capabilityAllow || {}),
    ...Object.values(cfg.commandAllow || {}),
  ]
  const ids = [...new Set(saved.flat().map(String))].filter((id) => !owners.has(id))
  const names = new Map<string, string>(
    friends.map(({ id, name }): [string, string] => [String(id), String(name)]),
  )
  const q = query.trim().toLowerCase()
  const matching = [...new Set([...ids, ...names.keys()])].filter(
    (id) =>
      !owners.has(id) &&
      (!q
        ? ids.includes(id) || names.has(id)
        : id.includes(q) || names.get(id)?.toLowerCase().includes(q)),
  )
  const entries = matching.slice(0, 50)
  const id = selected || (!q ? entries[0] : '')
  const open = Boolean(id && isOpen(id))
  const has = (key) =>
    key === 'chat'
      ? open
      : (cfg.capabilityAllow?.[key] || cfg.commandAllow?.[key] || []).includes(id)
  const canOpen = isChatId(q) && !owners.has(q) && !entries.includes(q)
  const permissions = catalog?.list || []
  const known = new Set(permissions.map(({ key }) => key))
  const inactive = Object.keys(cfg.commandAllow || {}).filter((key) => has(key) && !known.has(key))
  const quickId = quickId0.trim()
  const canQuickAdd = isChatId(quickId) && !owners.has(quickId) && !isOpen(quickId)
  const addPrivate = async (qq) => {
    if (!isChatId(qq) || owners.has(String(qq))) return
    if (await apply(String(qq), 'private', { chat: true })) {
      setSelected(String(qq))
      setQuickId('')
    }
  }
  const batchTokens = batchText.split(/[\s,，;；、]+/).filter(Boolean)
  const batchValid: string[] = batchTokens.filter(isChatId)
  const batchUnique = [...new Set(batchValid)]
  const ownerCount = batchUnique.filter((value) => owners.has(value)).length
  const batchIds = batchUnique.filter((value) => !owners.has(value))
  const batchAdd = batchIds.filter((value) => !isOpen(value))
  const tooManyBatchAdd = batchAdd.length > 500
  const batchDuplicates = batchValid.length - batchUnique.length
  const batchInvalid = batchTokens.length - batchValid.length
  const toggle = ({ key, label, description }) => {
    const publicFeature =
      (key === 'image' && cfg.imageGen.ownerOnly === false) ||
      (key === 'song' && cfg.song.ownerOnly === false)
    const hint = publicFeature ? `${description}。当前功能对所有白名单会话开放。` : description
    return (
      <Row key={key} label={label} hint={hint}>
        <Switch
          on={has(key)}
          title={label}
          disabled={busy}
          onChange={(value) => apply(id, 'private', { [key]: value })}
        />
      </Row>
    )
  }
  return (
    <div className="ab-permission-grid">
      <Card
        title="私聊用户"
        className="ab-permission-card"
        desc="按昵称选好友，或输入用户 ID 添加。"
      >
        <div className="ab-people-query">
          <Select
            ariaLabel="好友所属机器人"
            options={accounts}
            value={selectedAccount}
            placeholder={accounts.length ? '选择机器人' : '暂无在线机器人'}
            onChange={(value) => {
              friendRequest.current++
              setLoadingFriends(false)
              setSelected('')
              setFriendAccount(value)
            }}
          />
          <Btn
            small
            kind="ghost"
            disabled={!selectedAccount || loadingFriends}
            onClick={loadFriends}
          >
            {loadingFriends ? '读取中…' : friends.length ? '刷新好友' : '读取好友'}
          </Btn>
          <input
            className="ab-input wide"
            value={query}
            aria-label="搜索已授权用户或好友昵称"
            placeholder="搜索已授权用户或好友昵称"
            onChange={(e) => setQuery(e.target.value)}
            data-empty={(query ?? '') === '' || undefined}
          />
        </div>
        <div className="ab-people-add">
          <input
            className="ab-input"
            style={{ flex: 1, minWidth: 140 }}
            value={quickId0}
            aria-label="直接输入用户 ID 添加私聊"
            placeholder="输入用户 ID"
            onChange={(e) => setQuickId(e.target.value)}
            data-empty={(quickId0 ?? '') === '' || undefined}
          />
          <Btn kind="primary" disabled={busy || !canQuickAdd} onClick={() => addPrivate(quickId)}>
            添加私聊
          </Btn>
          <Btn small kind="primary" onClick={() => setBatchOpen(!batchOpen)}>
            {batchOpen ? '收起' : '批量添加'}
          </Btn>
        </div>
        {batchOpen ? (
          <div className="ab-permission-bulk">
            <div className="ab-flex" style={{ marginBottom: 6 }}>
              <b>批量添加私聊白名单</b>
              <div className="ab-spacer" />
              <Btn small kind="ghost" onClick={() => setBatchOpen(false)}>
                关闭
              </Btn>
            </div>
            <textarea
              className="ab-textarea"
              style={{ width: '100%', minHeight: 76, boxSizing: 'border-box' }}
              value={batchText}
              aria-label="批量用户 ID 列表"
              placeholder="粘贴用户 ID，支持换行、空格、逗号或顿号"
              onChange={(e) => setBatchText(e.target.value)}
              data-empty={(batchText ?? '') === '' || undefined}
            />
            <div className="ab-flex" style={{ flexWrap: 'wrap', marginTop: 6 }}>
              <span className="ab-muted ab-small">{`可新增 ${batchAdd.length} 人 · 重复 ${batchDuplicates} 个 · 跳过主人 ${ownerCount} 个 · 格式不对 ${batchInvalid} 条`}</span>
              <div className="ab-spacer" />
              <Btn
                small
                kind="primary"
                disabled={busy || !batchAdd.length || tooManyBatchAdd}
                onClick={async () => {
                  if (await applyMany(batchAdd)) setBatchText('')
                }}
              >{`批量添加 ${batchAdd.length} 人`}</Btn>
            </div>
          </div>
        ) : null}
        <div className="ab-permission-people">
          {entries.map((qq) => (
            <div key={qq} className="ab-permission-person-row">
              <button
                type="button"
                className={cx('ab-permission-person', qq === id && 'on')}
                aria-pressed={qq === id}
                disabled={busy}
                onClick={() => setSelected(qq)}
              >
                <span>
                  {names.get(qq) || qq}
                  {names.get(qq) ? <small>{qq}</small> : null}
                </span>
                <small>{isOpen(qq) ? '允许私聊' : ids.includes(qq) ? '已暂停' : '未授权'}</small>
              </button>
              {!isOpen(qq) ? (
                <Btn small kind="ghost" disabled={busy} onClick={() => addPrivate(qq)}>
                  添加
                </Btn>
              ) : null}
            </div>
          ))}
        </div>
        {canOpen ? (
          <Btn small disabled={busy} onClick={() => setSelected(q)}>{`查看 ${q} 的权限`}</Btn>
        ) : null}
        {!entries.length && !canOpen ? (
          <p className="ab-muted ab-small">
            {q ? '没有匹配的用户' : '读取好友后可以按昵称添加；也可以在上方直接输入用户 ID。'}
          </p>
        ) : null}
        {matching.length > entries.length ? (
          <p className="ab-muted ab-small">请继续输入，缩小搜索范围。</p>
        ) : null}
      </Card>
      {!id ? (
        <Card>
          <Empty text="选择一位私聊用户来管理授权" />
        </Card>
      ) : (
        <Card
          title={names.get(id) || id}
          className="ab-permission-card"
          desc={names.get(id) ? `ID ${id}` : undefined}
        >
          <div className="ab-permission-options">
            {toggle({
              key: 'chat',
              label: '允许私聊',
              description: '关闭会暂停这个人的其他授权，重新开启即可恢复。',
            })}
          </div>
          {!open ? (
            <p className="ab-muted ab-small">
              这个人目前无法私聊。可以先选好功能，开启私聊后授权生效。
            </p>
          ) : null}
          {catalog?.ok === false ? (
            <p className="ab-note err">{catalog.message || '读取可授权项失败'}</p>
          ) : null}
          {catalog?.ok ? (
            <Fragment>
              <div className="ab-flex" style={{ margin: '10px 0', flexWrap: 'wrap' }}>
                <Btn
                  small
                  disabled={busy || (open && has('help') && has('reset'))}
                  onClick={() => apply(id, 'private', { chat: true, help: true, reset: true })}
                >
                  {open ? '授予会话自助' : '开放私聊和会话自助'}
                </Btn>
                <span className="ab-muted ab-small">包含 /help、/reset</span>
              </div>
              {['功能', '命令', '扩展命令'].map((group) => {
                const items = permissions.filter((item) => item.group === group)
                if (!items.length) return null
                const collapsible = group !== '功能'
                const open = !collapsible || permissionGroupsOpen[group] === true
                const optionsId = `private-permissions-${group}`
                return (
                  <section key={group} className="ab-permission-section">
                    {collapsible ? (
                      <div className="ab-row ab-permission-group-row">
                        <div className="ab-label">
                          <b>{group}</b>
                        </div>
                        <div className="ab-ctl">
                          <button
                            type="button"
                            className="ab-btn sm primary"
                            aria-expanded={open}
                            aria-controls={optionsId}
                            onClick={() =>
                              setPermissionGroupsOpen((old) => ({ ...old, [group]: !open }))
                            }
                          >
                            {open ? '收起' : '展开'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <h4>{group}</h4>
                    )}
                    {open ? (
                      <div id={optionsId} className="ab-permission-options">
                        {items.map(toggle)}
                      </div>
                    ) : null}
                  </section>
                )
              })}
              {inactive.length ? (
                <section className="ab-permission-section">
                  <h4>当前不可用的授权</h4>
                  {inactive.map((key) =>
                    toggle({
                      key,
                      label: key,
                      description: '此模块命令未启用或已停止开放，可以撤销原授权。',
                    }),
                  )}
                </section>
              ) : null}
            </Fragment>
          ) : null}
          {modOn(st, 'memory') ? (
            <Row label="用户记忆">
              <PersonMemoryReset key={id} qq={id} toast={toast} />
            </Row>
          ) : null}
        </Card>
      )}
    </div>
  )
}

function GroupPermissions({ st, draft, setDraft, toast, reload, go }) {
  const [input, setInput] = useState('')
  const { busy, apply } = usePermissionSave(toast, reload)
  const id = input.trim()
  const groups = st.config.allow.groups
  return (
    <div className="ab-grid">
      <Card
        title="群消息设置"
        right={
          <Btn small onClick={() => go('group')}>
            打开群聊设置
          </Btn>
        }
        desc="选一个群，设置是否聊天、仅用模块，以及旁听。启用平台白名单时，还需将群加入对应机器人的白名单。"
      >
        <details className="ab-group-permission-block" open>
          <summary>群响应模式与旁听</summary>
          <GroupOverrides draft={draft} setDraft={setDraft} />
        </details>
        <details className="ab-group-permission-block" open>
          <summary style={{ cursor: 'pointer' }}>直接编辑群白名单</summary>
          <p className="ab-muted ab-small">
            这里仅改名单，操作立即生效。新群默认允许 AI 聊天；已有的「仅模块」限制保留。
          </p>
          <div className="ab-flex" style={{ flexWrap: 'wrap' }}>
            <input
              className="ab-input"
              aria-label="群 ID"
              placeholder="输入群 ID"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              data-empty={(input ?? '') === '' || undefined}
            />
            <Btn
              disabled={busy || !isChannelId(id) || groups.includes(id)}
              onClick={async () => {
                if (await apply(id, 'group', { chat: true })) setInput('')
              }}
            >
              添加群聊
            </Btn>
          </div>
          {groups.map((qq) => (
            <Row
              key={qq}
              label={qq}
              hint={
                (st.config.group.moduleOnlyGroups || []).includes(qq) ? '仅模块' : '允许 AI 聊天'
              }
            >
              <Btn small disabled={busy} onClick={() => apply(qq, 'group', { chat: false })}>
                移除
              </Btn>
            </Row>
          ))}
        </details>
      </Card>
    </div>
  )
}

function GroupOverrides({ draft, setDraft }) {
  const overrides = draft.group.overrides || {}
  const groupIds = [
    ...new Set([
      ...draft.allow.groups,
      ...(draft.group.disabledGroups || []),
      ...(draft.group.moduleOnlyGroups || []),
      ...Object.keys(overrides),
      ...(draft.memory.passiveGroups || []),
    ]),
  ]
  const [newGid, setNewGid] = useState('')
  const [selected, setSelected] = useState('')
  const selectedId = groupIds.includes(selected) ? selected : groupIds[0]
  const groupId = newGid.trim()
  const validGroupId = isChannelId(groupId)
  const modeLabel = (id) =>
    draft.group.disabledGroups?.includes(id)
      ? '不响应'
      : (draft.group.moduleOnlyGroups || []).includes(id)
        ? '仅模块'
        : 'AI 聊天'
  return (
    <div className="ab-grid">
      <Card title="选择群" desc="选一个群，设置它能做什么；改好后点「保存设置」。">
        <div className="ab-flex" style={{ marginBottom: 12 }}>
          <input
            className="ab-input"
            aria-label="查找或添加群 ID"
            placeholder="查找或添加群 ID"
            value={newGid}
            onChange={(e) => setNewGid(e.target.value)}
            data-empty={(newGid ?? '') === '' || undefined}
          />
          <Btn
            small
            disabled={!validGroupId}
            onClick={() => {
              if (!groupIds.includes(groupId))
                setDraft(setPath(draft, 'group.overrides', { ...overrides, [groupId]: {} }))
              setSelected(groupId)
              setNewGid('')
            }}
          >
            {groupIds.includes(groupId) ? '查看此群' : '添加群'}
          </Btn>
        </div>
        <div
          className="ab-flex"
          style={{ flexWrap: 'wrap', marginBottom: 12, maxHeight: 160, overflowY: 'auto' }}
        >
          {groupIds
            .filter((id) => id.includes(groupId))
            .map((id) => (
              <button
                key={id}
                type="button"
                className={cx('ab-chip', selectedId === id && 'on')}
                aria-pressed={selectedId === id}
                onClick={() => {
                  setSelected(id)
                  setNewGid('')
                }}
              >
                {id}
                <span className="n">{modeLabel(id)}</span>
              </button>
            ))}
        </div>
        {groupId && !groupIds.some((id) => id.includes(groupId)) ? (
          <p className="ab-muted ab-small">
            {validGroupId
              ? '尚未设置这个群；添加后不会自动开放聊天。'
              : '没有匹配的群；添加时需填完整的群 ID。'}
          </p>
        ) : null}
        {groupIds.length === 0 ? (
          <div className="ab-muted" style={{ marginBottom: 10 }}>
            输入群号后选择模式；添加一行不会自动开放聊天。
          </div>
        ) : (
          [selectedId].map((gid) => {
            const raw = overrides[gid]
            const mode = draft.group.disabledGroups?.includes(gid)
              ? 'off'
              : (draft.group.moduleOnlyGroups || []).includes(gid)
                ? 'modules'
                : 'chat'
            const changeMode = (value) => {
              setSelected(gid)
              const n = clone(draft)
              n.allow.groups =
                value === 'off'
                  ? n.allow.groups.filter((x) => x !== gid)
                  : [...new Set([...n.allow.groups, gid])]
              const disabled = n.group.disabledGroups || []
              n.group.disabledGroups =
                value === 'off'
                  ? [...new Set([...disabled, gid])]
                  : disabled.filter((x) => x !== gid)
              const restricted = n.group.moduleOnlyGroups || []
              n.group.moduleOnlyGroups =
                value === 'chat'
                  ? restricted.filter((x) => x !== gid)
                  : value === 'modules'
                    ? [...new Set([...restricted, gid])]
                    : restricted
              n.group.overrides[gid] = { ...o }
              setDraft(n)
            }
            const o = raw && typeof raw === 'object' ? raw : {}
            const chance = o.interjectChance ?? draft.group.interjectChance
            const proactive =
              (o.proactiveEnabled ?? draft.group.proactiveEnabled) !== false && chance > 0
            const engagedFlag = o.engagedEnabled ?? draft.group.engagedEnabled
            const engaged = typeof engagedFlag === 'boolean' ? engagedFlag : chance > 0
            const change = (key, value) => {
              const next = { ...o }
              if (value === '') delete next[key]
              else next[key] = value === 'on'
              setDraft(setPath(draft, 'group.overrides', { ...overrides, [gid]: next }))
            }
            return (
              <div
                key={gid}
                style={{ borderTop: '1px solid var(--ab-line)', paddingTop: 10, marginTop: 10 }}
              >
                <h3>{'群 ' + gid}</h3>
                <Row label="群响应模式">
                  <Select
                    ariaLabel={'群 ' + gid + ' 响应模式'}
                    value={mode}
                    options={[
                      { value: 'off', label: '不响应群消息' },
                      { value: 'modules', label: '仅模块' },
                      { value: 'chat', label: '允许 AI 聊天' },
                    ]}
                    onChange={changeMode}
                  />
                  {mode === 'off' ? (
                    <label className="ab-flex">
                      不响应时仍旁听
                      <Switch
                        title={'群 ' + gid + ' 不响应时仍旁听'}
                        on={(draft.memory.passiveGroups || []).includes(gid)}
                        onChange={(on) => {
                          const ids = draft.memory.passiveGroups || []
                          setDraft(
                            setPath(
                              draft,
                              'memory.passiveGroups',
                              on ? [...new Set([...ids, gid])] : ids.filter((x) => x !== gid),
                            ),
                          )
                        }}
                      />
                    </label>
                  ) : null}
                </Row>
                {mode !== 'chat' ? (
                  <div className="ab-note">
                    {mode === 'modules'
                      ? '群消息只交给模块；是否回应仍看各模块的开关、权限和时段。AI 聊天设置暂不生效。'
                      : '群消息不触发模块或 AI。' +
                        (!draft.enabled
                          ? '总开关已关闭，旁听暂不记录。'
                          : draft.debug
                            ? '调试模式不记录记忆。'
                            : !draft.memory.enabled
                              ? '记忆已关闭，旁听暂不记录。'
                              : '开启旁听只记新文字，不回复；记忆整理可能产生费用。')}
                  </div>
                ) : (
                  <p className="ab-muted ab-small">
                    被 @、引用或叫名字时按规则回复，仍受总开关、暂停和次数限制。
                  </p>
                )}
                <details key={gid + ':' + mode} open>
                  <summary style={{ cursor: 'pointer', margin: '12px 0' }}>
                    {mode === 'chat' ? 'AI 聊天设置' : 'AI 聊天设置（开启 AI 聊天后生效）'}
                  </summary>
                  {[
                    ['proactiveEnabled', '没人叫时主动插话'],
                    ['engagedEnabled', '聊起来后继续回应'],
                  ].map(([key, label]) => (
                    <Row
                      key={key}
                      label={label}
                      hint={
                        key === 'proactiveEnabled'
                          ? '没人叫它时，是否偶尔加入话题。'
                          : '最近 3 分钟聊过，可以继续接话，不必每次 @。'
                      }
                    >
                      <Select
                        ariaLabel={'群 ' + gid + ' ' + label}
                        value={typeof o[key] === 'boolean' ? (o[key] ? 'on' : 'off') : ''}
                        options={[
                          { value: '', label: '使用群聊通用设置' },
                          { value: 'on', label: '开' },
                          { value: 'off', label: '关' },
                        ]}
                        onChange={(v) => change(key, v)}
                      />
                    </Row>
                  ))}
                  <div className="ab-muted ab-small">{`接话规则：主动插话${proactive ? '开' : '关'}（基础 ${pct(chance)}%），继续回应${engaged ? '开' : '关'}。`}</div>
                  {chance === 0 ? (
                    <div className="ab-note warn">
                      概率为 0，不会主动插话；想继续接话，可以单独打开「聊起来后继续回应」。
                    </div>
                  ) : null}
                  <details open>
                    <summary style={{ cursor: 'pointer', margin: '12px 0' }}>
                      插话频率与次数
                    </summary>
                    <Row label="主动插话概率" hint="留空使用通用概率；0 表示不主动插话。">
                      <input
                        className="ab-input sm"
                        aria-label={'群 ' + gid + ' 插话概率'}
                        type="number"
                        min={0}
                        max={100}
                        placeholder={String(pct(draft.group.interjectChance))}
                        value={o.interjectChance == null ? '' : pct(o.interjectChance)}
                        onChange={(e) => {
                          const next = { ...o }
                          if (e.target.value === '') delete next.interjectChance
                          else
                            next.interjectChance =
                              Math.max(0, Math.min(100, Number(e.target.value))) / 100
                          setDraft(setPath(draft, 'group.overrides', { ...overrides, [gid]: next }))
                        }}
                        data-empty={
                          (o.interjectChance == null ? '' : (pct(o.interjectChance) ?? '')) ===
                            '' || undefined
                        }
                      />
                      <span className="ab-muted">%</span>
                    </Row>
                    <p className="ab-muted ab-small">
                      继续回应不使用主动插话概率，也不受主动插话间隔和每小时上限影响。
                    </p>
                    <p className="ab-muted ab-small">
                      {(() => {
                        const q = o.quietHours || draft.group.quietHours
                        return `不主动说话：${q[0] === q[1] ? '未设置' : q.map((v) => String(v).padStart(2, '0') + ':00').join('–')}；主动插话每小时最多 ${o.maxPerHour ?? draft.group.maxPerHour} 次；最多连续接话 ${o.engagedMax ?? draft.group.engagedMax} 次。`
                      })()}
                    </p>
                    <Btn
                      small
                      kind="ghost"
                      title="清除本群单独设置的接话规则；不改响应模式和旁听。"
                      disabled={!Object.keys(o).length}
                      onClick={() => {
                        const n = { ...overrides }
                        delete n[gid]
                        setDraft(setPath(draft, 'group.overrides', n))
                      }}
                    >
                      本群接话改用通用设置
                    </Btn>
                  </details>
                </details>
              </div>
            )
          })
        )}
      </Card>
    </div>
  )
}

export { Access, PrivatePermissions, GroupPermissions, usePermissionSave, GroupOverrides }
