import React from '../../core/ui/react.ts'
import { useRef, useState, useEffect } from '../../core/ui/react.ts'
import { post } from '../../core/api/api.ts'
import { Btn, Row, Select } from '../../core/ui/ui.ts'

export function SatoriAccount({ settings, change, instance = '', platform = settings.platform }) {
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef(0)
  useEffect(() => {
    setList(null)
    setError('')
    setBusy(false)
    return () => {
      request.current++
    }
  }, [settings.endpoint, settings.token, platform, instance])
  const discover = async () => {
    const n = ++request.current
    setBusy(true)
    setError('')
    const result = await post('/panel/satori/logins', {
      endpoint: settings.endpoint,
      token: settings.token,
      instance,
    })
    if (n !== request.current) return
    setBusy(false)
    if (!result.ok) {
      setList(null)
      setError(result.message)
      return
    }
    const bots = result.logins.filter(
      (bot) => platform !== 'qq' || ['qq', 'onebot'].includes(bot.platform),
    )
    setList(bots)
    if (!bots.length) setError('服务端未返回此平台的机器人，请检查服务端登录状态。')
  }
  const key = (p, id) => JSON.stringify([p || '', id])
  const value = settings.selfId ? key(settings.loginPlatform, settings.selfId) : ''
  const options = (list || []).map((bot) => ({
    value: key(bot.platform, bot.selfId),
    label: [bot.name, bot.platform, bot.selfId, bot.online ? '在线' : '离线']
      .filter(Boolean)
      .join(' · '),
  }))
  if (value && !options.some((o) => o.value === value))
    options.unshift({
      value,
      label: [settings.loginPlatform, settings.selfId, '已保存'].filter(Boolean).join(' · '),
    })
  return (
    <Row label="服务端机器人" hint="填写服务地址和令牌后读取账号，再选择要连接的机器人。">
      <div className="ab-satori-account">
        <Btn small disabled={busy || !settings.endpoint?.trim()} onClick={discover}>
          {busy ? '正在读取…' : list ? '刷新账号' : '读取账号'}
        </Btn>
        {options.length > 0 && (
          <Select
            ariaLabel="服务端机器人"
            value={value}
            options={options}
            placeholder="选择一个机器人"
            onChange={(raw) => {
              const [loginPlatform, selfId] = JSON.parse(raw)
              change({ loginPlatform, selfId })
            }}
          />
        )}
        {error && (
          <small role="alert" className="ab-note err">
            {error}
          </small>
        )}
      </div>
    </Row>
  )
}
