import { useState } from './react.ts'
import { Btn, h } from './ui.ts'
import { post } from '../api/api.ts'

export function ResetSettings({ id, instance = '', toast, reload }) {
  const [busy, setBusy] = useState(false)
  const reset = async () => {
    if (busy || !window.confirm('恢复默认配置？这会清除这份配置中填写的参数和凭据。')) return
    setBusy(true)
    try {
      const r = await post('/modules/reset-settings', { id, instance })
      if (!r.ok) throw Error(r.message || '恢复失败')
      await reload()
      toast('已恢复默认配置', 'ok')
    } catch (e) { toast(e.message, 'err') } finally { setBusy(false) }
  }
  return h(Btn, { small: true, kind: 'ghost', disabled: busy, onClick: reset }, busy ? '恢复中…' : '恢复默认配置项')
}
