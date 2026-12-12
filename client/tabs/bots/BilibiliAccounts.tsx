import React, { useEffect, useState } from '../../core/ui/react.ts'
import { confirmAction } from '../../core/ui/dialog.ts'
import { get, post } from '../../core/api/api.ts'
import { Btn } from '../../core/ui/ui.ts'
import { QQScan, useQQScan } from './QQScan.tsx'

export function BilibiliAccounts() {
  const [requestId, setRequestId] = useState('')
  const [accounts, setAccounts] = useState([] as string[])
  const scan = useQQScan(Boolean(requestId), requestId, '/bilibili/scan')
  useEffect(() => {
    let active = true
    void get('/bilibili/accounts').then((result) => {
      if (active && result.ok) setAccounts(result.accounts)
    })
    return () => {
      active = false
    }
  }, [scan.state.instance])
  async function forget(uid: string) {
    if (
      !(await confirmAction('退出 B 站账号 ' + uid + '？使用此账号的适配器和插件将需要重新登录。'))
    )
      return
    const result = await post('/bilibili/accounts/forget', { uid })
    if (result.ok) setAccounts((previous) => previous.filter((account) => account !== uid))
  }
  return (
    <div>
      {accounts.length ? (
        accounts.map((uid) => (
          <p key={uid}>
            UID {uid}{' '}
            <Btn small onClick={() => void forget(uid)}>
              退出账号
            </Btn>
          </p>
        ))
      ) : (
        <p>暂无已登录的哔哩哔哩账号</p>
      )}
      <Btn
        onClick={() =>
          setRequestId(
            Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
              n.toString(16).padStart(2, '0'),
            ).join(''),
          )
        }
      >
        扫码添加或更新账号
      </Btn>
      {requestId && <QQScan provider="哔哩哔哩" {...scan} />}
    </div>
  )
}
