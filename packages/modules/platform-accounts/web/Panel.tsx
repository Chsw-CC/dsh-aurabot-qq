import React, { useEffect, useRef, useState } from '../../../../client/core/ui/react.ts'
import { get, post } from '../../../../client/core/api/api.ts'
import { Btn, Card } from '../../../../client/core/ui/ui.ts'
import { confirmAction } from '../../../../client/core/ui/dialog.ts'
import { BilibiliAccounts } from '../../../../client/tabs/bots/BilibiliAccounts.tsx'
import type { PlatformAccountStatus } from '../../../sdk/types/platform-accounts.js'
import { RemoteBrowser } from '../../browser/web/RemoteBrowser.tsx'
import css from './panel.css'

const path = '/platform-accounts'
const names = {
  unknown: '尚未确认',
  public: '可读公开内容',
  signedIn: '已登录',
  login: '需要登录',
  verify: '需要人工验证',
  restricted: '网络受限',
}
const notes = {
  unknown: '点击检查状态，或在首次浏览时自动检查。',
  public: '网页可访问，尚未确认登录身份。',
  signedIn: '本机的机器人与插件可共用此登录。',
  login: '请使用平台 App 扫码，或在远程窗口登录。',
  verify: '请在远程窗口亲自完成验证。',
  restricted: '站点限制了当前网络。请稍后检查，扫码无法解除网络限制。',
}

export function PlatformAccountsPanel({ go, toast }) {
  const [data, set] = useState(null)
  const [busy, lock] = useState('')
  const [code, show] = useState(null)
  const [remote, connect] = useState('')
  const revision = useRef(0)
  function update(result) {
    if (result.accounts) {
      set(result)
      show((old) =>
        old && result.accounts.some((a) => a.site === old.site && a.pending === 'qr') ? old : null,
      )
    }
  }
  useEffect(() => {
    let live = true
    const n = revision.current
    const refresh = async () => {
      const result = await get(path)
      if (!live || n !== revision.current) return
      if (result.ok) update(result)
      else toast(result.message || '账号服务不可用', 'err')
    }
    if (!busy) void refresh()
    const timer = !busy && !remote ? setInterval(refresh, 4000) : null
    return () => {
      live = false
      if (timer) clearInterval(timer)
    }
  }, [busy, remote])
  async function act(site: string, action: string) {
    if (busy) return
    if (
      action === 'forget' &&
      !(await confirmAction(
        '清除本机的' + site + '专用登录资料？所有共用此账号的插件都需要重新登录。',
      ))
    )
      return
    revision.current++
    lock(site)
    try {
      const result = await post(path, { site, action })
      update(result)
      if (result.image) show({ site, image: result.image })
      if (!result.ok) toast(result.message || '操作失败', 'err')
      else if (action === 'open' || action === 'qr') {
        const row = result.accounts.find((a) => a.site === site)
        if (row?.interactionId) connect(row.interactionId)
        else if (row?.state === 'signedIn') toast('此账号已登录', 'ok')
      }
    } finally {
      lock('')
    }
  }
  return (
    <Card
      title="共享账号"
      desc="登录资料保存在当前 AuraBot 实例。B 站可添加多个 UID，其他平台各共用一个独立的浏览器资料目录。"
    >
      <style>{css}</style>
      {remote && (
        <RemoteBrowser
          id={remote}
          onClose={(message) => {
            connect('')
            if (message) toast(message, 'ok')
          }}
        />
      )}
      {data && !data.browser && (
        <p>
          需要浏览网页时请先{' '}
          <Btn small onClick={() => go('browser')}>
            启用浏览器
          </Btn>
        </p>
      )}
      <div className="pa-grid">
        <div className="pa-item pa-bili">
          <strong>哔哩哔哩</strong>
          {data?.bili ? (
            <BilibiliAccounts />
          ) : (
            data && (
              <Btn small onClick={() => go('ext:bilibili')}>
                启用哔哩哔哩账号服务
              </Btn>
            )
          )}
        </div>
        {data?.accounts.map((row: PlatformAccountStatus) => {
          const { site, state, pending } = row
          const disabled = !!busy || !data.browser
          return (
            <section key={site} className="pa-item">
              <div className="pa-head">
                <strong>{site}</strong>
                <span data-state={state}>
                  {busy === site
                    ? '处理中…'
                    : pending === 'remote'
                      ? '等待远程操作'
                      : pending
                        ? '等待扫码'
                        : names[state]}
                </span>
              </div>
              <p>
                {pending === 'remote'
                  ? '已保留原来的页面，验证成功后会自动继续。'
                  : pending
                    ? '请确认登录的是本机 AuraBot。二维码过期后可重新获取。'
                    : notes[state]}
              </p>
              {code?.site === site && pending === 'qr' && (
                <img className="pa-code" src={code.image} alt={site + '登录二维码'} />
              )}
              <div className="pa-actions">
                {state !== 'restricted' &&
                  state !== 'verify' &&
                  pending !== 'remote' &&
                  state !== 'signedIn' && (
                    <Btn small kind="primary" disabled={disabled} onClick={() => act(site, 'qr')}>
                      {pending ? '刷新二维码' : '扫码登录'}
                    </Btn>
                  )}
                <Btn
                  small
                  kind={pending === 'remote' ? 'primary' : undefined}
                  disabled={disabled || state === 'restricted'}
                  onClick={() =>
                    row.interactionId ? connect(row.interactionId) : act(site, 'open')
                  }
                >
                  {pending === 'remote' ? '继续验证' : '远程登录'}
                </Btn>
                <Btn
                  small
                  disabled={disabled || pending === 'remote'}
                  onClick={() => act(site, 'check')}
                >
                  检查状态
                </Btn>
                {pending ? (
                  <Btn small disabled={!!busy} onClick={() => act(site, 'cancel')}>
                    结束登录
                  </Btn>
                ) : (
                  <Btn small disabled={!!busy} onClick={() => act(site, 'forget')}>
                    清除资料
                  </Btn>
                )}
              </div>
            </section>
          )
        })}
      </div>
    </Card>
  )
}
