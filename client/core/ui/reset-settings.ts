import { confirmRemoval } from './dialog.ts'
import { pluginEnabled, pluginTab } from '../nav.ts'
import { useState } from './react.ts'
import { navIcon } from './icons.ts'
import { Btn, Switch, h } from './ui.ts'
import { ScriptTakeover, scriptSlots, useLocalScripts } from './script-takeover.ts'
import { post } from '../api/api.ts'

export function ConflictNotice({ mod, go }) {
  if (!mod?.conflictWith) return null
  const keys = [...new Set([mod.key || mod.id, mod.conflictWith])]
  return h('div', { role: 'alert', className: 'ab-note err' }, mod.error, ' ',
    keys.map(id => h(Btn, { key: id, small: true, onClick: () => go(pluginTab(id)) }, id + ' 配置')))
}

export function PluginControls({ mod, instance, probeService, st, setDraft, toast, onModuleChange, reload, go, changePlugin }) {
  const [busy, setBusy] = useState(false)
  const [fields, setFields] = useState(null as { path: string[]; label: string; value: unknown }[] | null)
  const [query, setQuery] = useState('')
  const [account, setAccount] = useState('')
  const accounts = (st.connections || []).filter(row => row.selfId && row.status === 'online')
  const accountKey = row => JSON.stringify([row.platform, row.id, row.selfId])
  const chosen = accounts.find(row => accountKey(row) === account) || (accounts.length === 1 && accounts[0])
  const service = instance ? mod.instances?.find(item => item.id === instance) : mod
  const probe = async () => {
    setBusy(true)
    try {
      await probeService(service.key || mod.id, chosen ? { platform: chosen.platform, botId: chosen.id, selfId: chosen.selfId } : undefined)
    } finally { setBusy(false) }
  }
  const chooseField = async () => {
    if (fields) { setFields(null); return }
    setBusy(true)
    try {
      const result = await post('/modules/default-settings', { id: mod.id })
      if (!result.ok) throw Error(result.message)
      const options = []
      function collect(path: string[], value: unknown, label: string) {
        if (path.some(key => ['__proto__', 'constructor', 'prototype'].includes(key))) return
        if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length) {
          for (const [key, child] of Object.entries(value)) collect([...path, key], child, label + ' · ' + key)
        } else options.push({ path, label, value })
      }
      for (const [key, value] of Object.entries(result.sections)) collect([key], value, key)
      for (const field of mod.settings.filter(field => !field.hidden)) {
        const value = result.settings[field.key] ?? field.default
        if (value !== undefined || field.type === 'password') collect(['ext', mod.id, field.key], field.type === 'password' ? null : value, field.label || field.key)
      }
      setFields(options)
      setQuery('')
    } catch (error) { toast(error.message, 'err') } finally { setBusy(false) }
  }
  const resetField = ({ path, value }) => {
    setDraft(current => {
      const next = structuredClone(current)
      let parent = next
      for (const key of path.slice(0, -1)) parent = parent[key] ??= {}
      const key = path.at(-1)
      parent[key] = value === '' && parent[key + 'Set'] ? null : structuredClone(value)
      return next
    })
    setFields(null)
  }
  const slot = scriptSlots[mod.id]
  const scripts = useLocalScripts(Boolean(slot), st.config.local)
  const reset = async () => {
    setBusy(true)
    try {
      const result = await post('/modules/default-settings', { id: mod.id })
      if (!result.ok) throw Error(result.message)
      setDraft(current => {
        const { changed, settings, sections } = result.preview
        const next = { ...current, ...sections, ext: { ...current.ext } }
        if (settings === undefined) delete next.ext[mod.id]
        else next.ext[mod.id] = { ...settings, ...(current.ext?.[mod.id]?.instances && { instances: current.ext[mod.id].instances }) }
        const pending = new Set(current._resetModules || [])
        if (changed) pending.add(mod.id)
        else pending.delete(mod.id)
        if (pending.size) next._resetModules = [...pending]
        else delete next._resetModules
        return next
      })
    } catch (error) { toast(error.message, 'err') }
    finally { setBusy(false) }
  }
  const toggle = async enabled => {
    setBusy(true)
    try {
      await changePlugin(mod, enabled)
    } catch (error) { toast(error.message, 'err') } finally { setBusy(false) }
  }
  const uninstall = async () => {
    const purge = await confirmRemoval(mod.name, '插件将从当前安装列表移除。')
    if (purge === null) return
    setBusy(true)
    try {
      const result = await post(mod.community ? '/modules/community/remove' : '/modules/remove', { id: mod.id, purge })
      if (!result.ok) throw Error(result.message)
      onModuleChange({ modules: result.modules || result.list })
      await reload()
      go('modules')
      toast(result.message, 'ok')
    } catch (error) { toast(error.message, 'err') } finally { setBusy(false) }
  }
  return h('div', { className: 'ab-plugin-controls' },
    h(ConflictNotice, { mod, go }),
    mod.serviceState && mod.running && mod.id === 'stickers' && accounts.length > 1 && h('select', { className: 'ab-input', 'aria-label': '测试表情的账号', value: account, onChange: e => setAccount(e.target.value) },
      h('option', { value: '' }, '选择测试账号'), accounts.map(row => h('option', { key: accountKey(row), value: accountKey(row) }, row.platform + ' · ' + (row.nickname || row.selfId) + ' · ' + row.id))),
    service?.serviceState && service.serviceState === 'untested' && service.running && !['browser', 'ffmpeg'].includes(mod.id) && h('small', { className: 'ab-muted' }, '经测试后才能确认服务可成功调用'),
    service?.serviceState && h(Btn, { kind: 'secondary', disabled: busy || !service.running || service.serviceState === 'testing' || (mod.id === 'stickers' && !chosen), title: '调用已保存配置的服务。生成测试内容可能消耗额度。', onClick: probe },
      service.serviceState === 'testing' ? '正在检测…' : service.serviceState === 'ready' ? '重新测试服务' : '测试服务'),
    h(ScriptTakeover, { script: scripts.find(item => item.slot === slot) }),
    h('label', null, instance ? '整个插件' : '插件总开关', h(Switch, { on: pluginEnabled(mod), disabled: busy, title: instance ? '同时启停此插件的所有实例' : '插件总开关', onChange: toggle })),
    h('div', { className: 'ab-reset-picker', onBlur: e => { if (!e.currentTarget.contains(e.relatedTarget)) setFields(null) },
      onKeyDown: e => { if (e.key === 'Escape') { setFields(null); e.currentTarget.querySelector('[aria-expanded]')?.focus() } } },
      h(Btn, { small: true, kind: 'ghost', disabled: busy, onClick: reset }, '恢复默认配置项'),
      h('button', { type: 'button', className: 'ab-reset-chevron', title: '按配置项恢复', 'aria-label': '按配置项恢复', 'aria-expanded': Boolean(fields),
        disabled: busy, onClick: chooseField }, navIcon('m6 9 6 6 6-6')),
      fields && h('div', { className: 'ab-reset-options' }, h('input', { autoFocus: true, className: 'ab-input', placeholder: '查找配置项',
        'aria-label': '查找配置项', value: query, onChange: e => setQuery(e.target.value) }),
        fields.filter(f => (f.label + ' ' + f.path.join('.')).toLowerCase().includes(query.trim().toLowerCase())).map(field =>
          h('button', { key: JSON.stringify(field.path), type: 'button', onClick: () => resetField(field), title: field.path.join('.') }, field.label)),
        !fields.length && h('small', null, '插件没有声明配置项'))),
    mod.hasUser && !(mod.builtin && mod.kind === 'adapter') && h('details', { className: 'ab-plugin-more',
      onBlur: e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false },
      onKeyDown: e => { if (e.key === 'Escape') { e.currentTarget.open = false; e.currentTarget.querySelector('summary')?.focus() } } },
      h('summary', { 'aria-label': '更多插件操作', title: '更多插件操作' }, h('span', { className: 'ab-more-label' }, '更多'), h('span', { className: 'ab-more-icon', 'aria-hidden': true }, '•••')),
      h('div', { className: 'ab-reset-options' },
        h(Btn, { small: true, kind: 'danger', disabled: busy, onClick: uninstall }, mod.builtin ? '卸载副本' : '卸载'))))
}
