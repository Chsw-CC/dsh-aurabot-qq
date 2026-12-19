import React, { useState } from '../../core/ui/react.ts'
import { Btn, Card, Select } from '../../core/ui/ui.ts'
import { useModels } from '../../core/ui/ModelAvailability.tsx'
import { profileKey, profileError, type RuntimeProfile } from '../../../src/core/config/runtime-profiles.ts'
import { supportsAdapterScope } from './bot-scope-state.ts'

const option = (value: string, label: string) => ({ value, label })
function choices(options, value: string) {
  return value && !options.some(item => item.value === value)
    ? [...options, option(value, value + '（不可用）')] : options
}

export function RuntimeProfiles({ instance, st, draft, setDraft }) {
  const [selected, select] = useState('')
  const [account, choose] = useState('')
  const [group, setGroup] = useState('')
  const [error, setError] = useState('')
  const { list } = useModels()
  const bots = (st.connections || []).filter(row => (row.instanceId || row.instance || row.id) === instance)
  const bot = bots.find(row => row.id === account) || bots[0]
  if (!bot?.platform || !bot.id) return null
  const profiles: RuntimeProfile[] = draft.runtimeProfiles || []
  const current = profiles.find(row => row.id === selected) || profiles[0]
  const here = row => row.botId === bot.id && row.platform === bot.platform
  const bindings = profiles.flatMap(profile => profile.bindings.filter(here).map(row => ({
    groupId: row.groupId, profile: profile.id,
  })))
  const options = profiles.map(row => option(row.id, row.name))
  const update = (rows: RuntimeProfile[]) => setDraft(prev => ({ ...prev, runtimeProfiles: rows }))
  const change = (patch: Partial<RuntimeProfile>) =>
    update(profiles.map(row => row === current ? { ...row, ...patch } : row))
  const assign = (groupId: string, id: string) => {
    update(profiles.map(row => {
      const bindings = row.bindings.filter(b => !(here(b) && b.groupId === groupId))
      if (row.id === id) bindings.push({ platform: bot.platform, botId: bot.id, groupId })
      return { ...row, bindings }
    }))
    if (id) select(id)
    setError('')
  }
  const create = () => {
    const id = 'p-' + Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-')
    update([...profiles, { id, name: '方案 ' + (profiles.length + 1), persona: '', services: {},
      bindings: [], proxy: '', isolate: [] }])
    select(id)
  }
  const remove = () => {
    if (current.bindings.length) return
    setDraft(prev => {
      const overrides = { ...prev.botOverrides }
      for (const [plugin, rows] of Object.entries<any>(overrides)) {
        if (!rows[profileKey(current.id)]) continue
        const copy = { ...rows }
        delete copy[profileKey(current.id)]
        overrides[plugin] = copy
      }
      return { ...prev, runtimeProfiles: profiles.filter(p => p !== current), botOverrides: overrides }
    })
    select('')
  }
  const modules = st.modules || []
  const display = (id: string) => modules.find(m => m.id === id)?.name || id
  const services = st.profileServices || []
  const validation = profileError(profiles)
  return <Card title="运行方案" desc="群聊优先使用单独绑定的方案，其余会话沿用适配器默认设置。多个群可以共用同一份方案。">
    <div className="ab-grid">
      {bots.length > 1 && <Select ariaLabel="选择机器人" value={bot.id}
        options={bots.map(row => option(row.id, row.nickname || row.id))} onChange={choose} />}
      <label>适配器默认方案
        <Select ariaLabel="适配器默认方案" value={bindings.find(b => !b.groupId)?.profile || ''}
          options={[option('', '沿用原配置'), ...options]} onChange={id => assign('', id)} />
      </label>
      {bindings.filter(b => b.groupId).map(b => <div key={b.groupId} className="ab-flex">
        <strong>群 {b.groupId}</strong>
        <Select ariaLabel={'群 ' + b.groupId + ' 的方案'} value={b.profile}
          options={options} onChange={id => assign(b.groupId, id)} />
        <Btn onClick={() => select(b.profile)}>编辑方案</Btn>
        <Btn onClick={() => assign(b.groupId, '')}>解除绑定</Btn>
      </div>)}
      <div className="ab-flex">
        <Btn onClick={create}>＋ 新建方案</Btn>
        {current && <Select ariaLabel="编辑运行方案" value={current.id} options={options} onChange={select} />}
      </div>
      {current && <>
        <div className="ab-flex">
          <input className="ab-input" placeholder="群号或群 ID" value={group}
            onChange={e => { setGroup(e.target.value); setError('') }} />
          <Btn disabled={!group.trim()} onClick={() => {
            if (bindings.some(b => b.groupId === group.trim())) return setError('该群已绑定，请在上方切换方案。')
            assign(group.trim(), current.id)
            setGroup('')
          }}>绑定到当前方案</Btn>
        </div>
        {error && <small role="alert">{error}</small>}
        <small>修改将影响全部 {current.bindings.length} 处绑定。在各插件的配置栏中选择此方案，可以单独设置音色等参数。</small>
        <label>方案名称<input className="ab-input" value={current.name} onChange={e => change({ name: e.target.value })} /></label>
        <label>人格<Select ariaLabel="方案人格" value={current.persona}
          options={choices([option('', '跟随适配器'), ...(st.personas || []).map(p => option(p.id, p.name || p.id))], current.persona)}
          onChange={persona => change({ persona })} /></label>
        <label>聊天模型<Select ariaLabel="方案模型" value={current.model || ''}
          options={choices([option('', '继承原模型设置'), ...(list || []).map(m => option(m.provider + '::' + m.model, m.model + ' · ' + m.provider))], current.model || '')}
          onChange={model => change({ model })} /></label>
        <label>内置 HTTP 代理<input className="ab-input" value={current.proxy} placeholder="留空继承，例如 http://127.0.0.1:7890"
          onChange={e => change({ proxy: e.target.value.trim() })} /></label>
        <small>社区 HTTP 服务请在对应插件中配置代理。只对通过框架 HTTP 服务发起的请求生效。</small>
        {[...new Set<string>([...services.filter(s => s.providers.length > 1 || !s.defaultProvider ||
          ['voice', 'http'].includes(s.name)).map(s => s.name), ...Object.keys(current.services)])].map(name => {
          const service = services.find(s => s.name === name)
          const value = current.services[name] || ''
          const label = name === 'voice' ? '语音服务' : name === 'http' ? 'HTTP 服务' : name
          return <label key={name}>{label}
            <Select ariaLabel={label} value={value}
              options={choices([option('', service?.defaultProvider ? '继承 · ' + display(service.defaultProvider) : '未指定'),
                ...(service?.providers || []).map(id => option(id, display(id)))], value)}
              onChange={id => {
                const services = { ...current.services }
                if (id) services[name] = id
                else delete services[name]
                change({ services })
              }} />
          </label>
        })}
        <details><summary>独立插件数据（{current.isolate.length}）</summary>
          <p>勾选后，该方案在此机器人上单独使用插件的 botScope 缓存和目录。插件自行管理的数据库及共享文件仍遵循插件自己的策略。</p>
          <div className="ab-grid">{modules.filter(m => supportsAdapterScope(m)).map(m =>
            <label key={m.id}><input type="checkbox" checked={current.isolate.includes(m.id)}
              onChange={e => change({ isolate: e.target.checked ? [...current.isolate, m.id] : current.isolate.filter(id => id !== m.id) })}/>
              {m.name || m.id}</label>)}</div>
        </details>
        {!current.bindings.length && <Btn onClick={remove}>删除未绑定方案及其配置</Btn>}
        {validation && <small role="alert">{validation}</small>}
      </>}
    </div>
  </Card>
}
