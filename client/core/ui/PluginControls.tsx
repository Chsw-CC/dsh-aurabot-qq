import React from './react.ts'
import { confirmRemoval } from './dialog.ts'
import { pluginEnabled, pluginTab } from '../nav.ts'
import { useState } from './react.ts'
import { Btn, Switch } from './ui.ts'
import { ScriptTakeover, scriptSlots, useLocalScripts } from './script-takeover.ts'
import { post } from '../api/api.ts'
import type { BotScopeOption } from '../../tabs/system/BotScopeBar.tsx'

export function ConflictNotice({ mod, go }) {
  if (!mod?.conflictWith) return null
  const keys = [...new Set([mod.key || mod.id, mod.conflictWith])]
  return (
    <div role="alert" className="ab-note err">
      {mod.error}{' '}
      {keys.map((id) => (
        <Btn key={id} small onClick={() => go(pluginTab(id))}>
          {id + ' 配置'}
        </Btn>
      ))}
    </div>
  )
}

export function PluginControls({
  mod,
  instance,
  probeService,
  st,
  draft = undefined,
  setDraft,
  toast,
  onModuleChange,
  reload,
  go,
  changePlugin,
  botScopeOptions = undefined,
  botScopeKey = '',
  onSelectBotScope = undefined,
  onAddBotScope = undefined,
  onRemoveBotScope = undefined,
}: {
  mod: any
  instance?: string
  probeService?: any
  st: any
  draft?: any
  setDraft?: any
  toast: any
  onModuleChange: any
  reload: any
  go: any
  changePlugin: any
  botScopeOptions?: BotScopeOption[]
  botScopeKey?: string
  onSelectBotScope?: (key: string) => void
  onAddBotScope?: (opt: BotScopeOption) => void
  onRemoveBotScope?: (key: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [account, setAccount] = useState('')
  const accounts = (st.connections || []).filter((row) => row.selfId && row.status === 'online')
  const accountKey = (row) => JSON.stringify([row.platform, row.id, row.selfId])
  const chosen =
    accounts.find((row) => accountKey(row) === account) || (accounts.length === 1 && accounts[0])
  const service = instance ? mod.instances?.find((item) => item.id === instance) : mod
  const probe = async () => {
    setBusy(true)
    try {
      await probeService(
        service.key || mod.id,
        chosen
          ? {
              platform: chosen.platform,
              botId: chosen.id,
              selfId: chosen.selfId,
            }
          : undefined,
      )
    } finally {
      setBusy(false)
    }
  }
  const slot = scriptSlots[mod.id]
  const scripts = useLocalScripts(Boolean(slot), st.config?.local)
  const reusableAdapter = Boolean(mod.reusable && mod.kind === 'adapter')
  const savedInstances = Array.isArray(st.config?.ext?.[mod.id]?.instances)
    ? st.config.ext[mod.id].instances
    : []
  const savedInstance = instance ? savedInstances.find((row) => row.id === instance) : null
  const switchOn = reusableAdapter
    ? instance
      ? pluginEnabled(mod) && savedInstance?.enabled !== false
      : pluginEnabled(mod) && mod.baseEnabled !== false
    : pluginEnabled(mod)
  const switchLabel = reusableAdapter
    ? instance || savedInstances.length > 0
      ? '启用此实例'
      : '插件总开关'
    : instance
      ? '整个插件'
      : '插件总开关'
  const toggle = async (enabled) => {
    setBusy(true)
    try {
      await changePlugin(mod, enabled, instance || '')
    } catch (error) {
      toast(error.message, 'err')
    } finally {
      setBusy(false)
    }
  }
  const uninstall = async () => {
    const purge = await confirmRemoval(mod.name, '插件将从当前安装列表移除。')
    if (purge === null) return
    setBusy(true)
    try {
      const result = await post(mod.community ? '/modules/community/remove' : '/modules/remove', {
        id: mod.id,
        purge,
      })
      if (!result.ok) throw Error(result.message)
      onModuleChange({ modules: result.modules || result.list })
      await reload()
      go('modules')
      toast(result.message, 'ok')
    } catch (error) {
      toast(error.message, 'err')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="ab-plugin-controls">
      <ConflictNotice mod={mod} go={go} />
      {mod.serviceState && mod.running && mod.id === 'stickers' && accounts.length > 1 && (
        <select
          className="ab-input"
          aria-label="测试表情的账号"
          value={account}
          onChange={(e) => setAccount(e.target.value)}
          data-empty={(account ?? '') === '' || undefined}
        >
          <option value="">选择测试账号</option>
          {accounts.map((row) => (
            <option key={accountKey(row)} value={accountKey(row)}>
              {row.platform +
                ' · ' +
                (row.nickname || row.appId || row.selfId) +
                (row.appId ? '' : ' · ' + row.id)}
            </option>
          ))}
        </select>
      )}
      {service?.serviceState && (
        <Btn
          kind="secondary"
          disabled={
            busy ||
            !service.running ||
            service.serviceState === 'testing' ||
            (mod.id === 'stickers' && !chosen)
          }
          title="调用已保存配置的服务。生成测试内容可能消耗额度。"
          onClick={probe}
        >
          {service.serviceState === 'testing'
            ? '正在检测…'
            : service.serviceState === 'ready'
              ? '重新测试服务'
              : '测试服务'}
        </Btn>
      )}
      <ScriptTakeover script={scripts.find((item) => item.slot === slot)} />
      {mod.locked ? null : (
        <label>
          {switchLabel}
          <Switch
            on={switchOn}
            disabled={busy}
            title={
              reusableAdapter
                ? '仅启停当前适配器实例，不影响其他账号'
                : mod.serviceState
                  ? '手动开启时会实际测试服务，可能消耗额度'
                  : instance
                    ? '同时启停此插件的所有实例'
                    : '插件总开关'
            }
            onChange={toggle}
          />
        </label>
      )}
      {mod.hasUser && !mod.locked && !(mod.builtin && mod.kind === 'adapter') && (
        <details
          className="ab-plugin-more"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.currentTarget.open = false
              e.currentTarget.querySelector('summary')?.focus()
            }
          }}
        >
          <summary aria-label="更多插件操作" title="更多插件操作">
            <span className="ab-more-label">更多</span>
            <span className="ab-more-icon" aria-hidden>
              •••
            </span>
          </summary>
          <div className="ab-reset-options">
            <Btn small kind="danger" disabled={busy} onClick={uninstall}>
              {mod.builtin ? '卸载副本' : '卸载'}
            </Btn>
          </div>
        </details>
      )}
    </div>
  )
}
