import React, { useEffect } from '../core/ui/react.ts'
import { panelGet } from '../core/api/api.ts'
import styles from './v1-rollback.css'

export function openV1(boot) {
  if (!boot?.ok || !boot.bootId || !/^1\./.test(boot.version)) return false
  const url = new URL(location.href)
  if (url.searchParams.get('aurabotBoot') === boot.bootId) return false
  url.searchParams.set('aurabotBoot', boot.bootId)
  url.searchParams.set('aurabotTab', 'overview')
  try { localStorage.setItem('aurabot.tab', 'overview') } catch {}
  location.replace(url.href)
  return true
}

export function RollbackProgress({ task }) {
  const stages = ['核对安装', '下载 V1', '安装依赖', '校验文件', '重载插件']
  const step = ['resolve', 'metadata'].includes(task.phase) ? 0 : ['check', 'download', 'install', 'verify', 'reload'].indexOf(task.phase)
  const fraction = step === 1 && task.total ? task.received / task.total : null
  const mib = (bytes) => (bytes / 1048576).toFixed(1)
  const detail = task.retry ? '网络中断，准备第 ' + task.retry + ' / 3 次尝试…'
    : task.phase === 'resolve' ? '正在检测最新 V1 正式版'
    : task.phase === 'metadata' ? '正在核对 V1 发布包'
    : fraction !== null
    ? mib(task.received) + ' / ' + mib(task.total) + ' MiB'
    : step === 4 ? '等待 V1 启动后自动打开概览' : '正在' + stages[step]
  return (
    <div className="ab-rollback">
      <style>{styles}</style>
      <div className="ab-rollback-detail">
        <strong>{task.version && 'v' + task.version + ' · '}{detail}</strong>
        <small>{fraction !== null ? Math.floor(fraction * 100) + '%' : '第 ' + (step + 1) + ' / 5 步'}</small>
      </div>
      <div className="ab-rollback-track" role="progressbar" aria-label="回退到 V1"
        aria-valuetext={detail} aria-valuenow={fraction === null ? undefined : Math.floor(fraction * 100)}>
        {stages.map((stage, i) => (
          <div key={stage} aria-current={i === step ? 'step' : undefined}>
            <span><i className={i === step && fraction === null ? 'pending' : ''}
              style={{ width: (i < step ? 100 : i > step ? 0 : (fraction ?? 0.4) * 100) + '%' }} /></span>
            {stage}
          </div>
        ))}
      </div>
    </div>
  )
}

export function useRollbackProgress(watching, follow) {
  useEffect(() => {
    if (!watching) return
    let stopped = false, timer, waitingSince, expected
    const poll = async () => {
      const { rollback: task } = await panelGet('/panel/v1/rollback', {})
      if (stopped) return
      if (task) {
        expected = task.version || expected
        follow(task)
        if (!task.busy) return
      }
      if (!task || task.phase === 'reload') {
        waitingSince ??= Date.now()
        const boot = await panelGet('/panel/bootstrap', {})
        if (stopped || ((!expected || boot.version === expected) && openV1(boot))) return
        if (!task && boot.code === 'BOOTSTRAPPING') follow({ busy: true, phase: 'reload' })
        if (Date.now() - waitingSince >= 60000) {
          follow({ busy: false, message: '无法确认 V1 已启动，请检查 DSH 插件版本。若已安装 V1，请重启 DSH。' })
          return
        }
      } else waitingSince = undefined
      timer = setTimeout(poll, 450)
    }
    void poll()
    return () => { stopped = true; clearTimeout(timer) }
  }, [watching])
}
