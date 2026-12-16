import React, { useEffect } from '../core/ui/react.ts'
import { panelGet } from '../core/api/api.ts'
import { FrameworkUpdate, useUpdateControls } from '../core/ui/FrameworkUpdate.tsx'

export function openV1(boot) {
  if (!boot?.ok || !boot.bootId || !/^1\./.test(boot.version)) return false
  const url = new URL(location.href)
  if (url.searchParams.get('aurabotBoot') === boot.bootId) return false
  url.searchParams.set('aurabotBoot', boot.bootId)
  url.searchParams.set('aurabotTab', 'overview')
  try {
    localStorage.setItem('aurabot.tab', 'overview')
  } catch {}
  location.replace(url.href)
  return true
}

export function RollbackProgress({ task }) {
  const update = useUpdateControls(task)
  return <FrameworkUpdate update={update} />
}

export function useRollbackProgress(watching, follow) {
  useEffect(() => {
    if (!watching) return
    let stopped = false,
      timer,
      waitingSince,
      expected,
      manualUrl
    const poll = async () => {
      const { rollback: task } = await panelGet('/panel/v1/rollback', {})
      if (stopped) return
      if (task) {
        expected = task.version || expected
        manualUrl = task.manualUrl || manualUrl
        follow(task.pendingReload ? { ...task, phase: 'reload', busy: true } : task)
        if (!task.busy && !task.pendingReload) return
      }
      if (!task || task.pendingReload || task.phase === 'reload') {
        waitingSince ??= Date.now()
        const boot = await panelGet('/panel/bootstrap', {})
        if (stopped || ((!expected || boot.version === expected) && openV1(boot))) return
        if (!task && boot.code === 'BOOTSTRAPPING') follow({ busy: true, phase: 'reload' })
        if (Date.now() - waitingSince >= 60000) {
          follow({
            busy: false,
            phase: 'failed',
            manualUrl,
            message:
              '未能确认 V1 已启动。' +
              (boot.version ? '当前运行 v' + boot.version + '。' : '') +
              '请核对 DSH 插件版本，若已安装 V1，请完全退出 DSH 后重启。',
          })
          return
        }
      } else waitingSince = undefined
      timer = setTimeout(poll, 450)
    }
    void poll()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [watching])
}
