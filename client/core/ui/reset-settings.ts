import { pluginEnabled, togglePlugin } from '../nav.ts'
import { useState } from './react.ts'
import { Btn, Switch, h } from './ui.ts'
import { ScriptTakeover, scriptSlots, useLocalScripts } from './script-takeover.ts'
import { post } from '../api/api.ts'

export function PluginControls({ mod, st, setDraft, toast, onModuleChange }) {
  const [busy, setBusy] = useState(false)
  const slot = scriptSlots[mod.id]
  const scripts = useLocalScripts(Boolean(slot), st.config.local)
  const reset = async () => {
    setBusy(true)
    try {
      const result = await post('/modules/default-settings', { id: mod.id })
      if (!result.ok) throw Error(result.message)
      setDraft(current => {
        const own = current.ext?.[mod.id] || {}
        const settings = { ...result.settings, ...(own.instances && { instances: own.instances }) }
        return { ...current, ...result.sections, ext: { ...current.ext, [mod.id]: settings },
          _resetModules: [...new Set([...(current._resetModules || []), mod.id])] }
      })
    } catch (error) { toast(error.message, 'err') }
    finally { setBusy(false) }
  }
  const toggle = async enabled => {
    setBusy(true)
    try {
      const result = await post('/save', togglePlugin(mod, enabled))
      if (!result.ok) throw Error(result.message)
      onModuleChange(result)
    } catch (error) { toast(error.message, 'err') } finally { setBusy(false) }
  }
  return h('div', { className: 'ab-flex' },
    h(ScriptTakeover, { script: scripts.find(item => item.slot === slot) }),
    h(Btn, { small: true, kind: 'ghost', disabled: busy, onClick: reset }, '恢复默认配置项'),
    h(Switch, { on: pluginEnabled(mod, st.config), disabled: busy, title: '启用 ' + mod.name, onChange: toggle }))
}
