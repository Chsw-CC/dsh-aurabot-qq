import React, { useState, useEffect } from '../../../../client/core/ui/react.ts'
import { get, post } from '../../../../client/core/api/api.ts'
import { setPath } from '../../../../client/core/ui/format.ts'
import { Btn, Range, Row, Select, useField } from '../../../../client/core/ui/ui.ts'

export function BreezeVoices({ b, draft, setDraft }) {
  const [list, setList] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const load = async () => {
    setBusy(true)
    setErr('')
    try {
      const r = await get('/voice/breeze-voices')
      if (r && r.ok) setList(r.voices || [])
      else setErr(r?.message || '拉不到音色列表')
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }
  const cur = String(b?.voiceId || '')
  const opts = (list || []).map((v) => ({
    value: v.id,
    label: v.name || v.id,
    desc:
      [v.origin === 'cloned' ? '克隆' : v.origin, v.desc]
        .filter(Boolean)
        .join(' · ') || undefined,
  }))
  if (list && cur && !opts.some((o) => o.value === cur))
    opts.unshift({
      value: cur,
      label: cur,
      desc: '当前配置里的音色（不在列表里）',
    })
  return (
    <div>
      <Row
        label="Breeze 音色"
        hint={
          list
            ? '共 ' + list.length + ' 个，选一个就填进上面的音色 id'
            : '点「列出音色」从 Breeze 拉列表，选中自动填 id，不用去官网抄'
        }
      >
        <div className="ab-flex">
          {list ? (
            <Select
              width={340}
              value={cur}
              options={opts}
              onChange={(v) =>
                setDraft(setPath(draft, 'voice.breeze.voiceId', v))
              }
            />
          ) : null}
          <Btn small kind="ghost" disabled={busy} onClick={load}>
            {busy ? '拉取中…' : list ? '刷新' : '列出音色'}
          </Btn>
        </div>
      </Row>
      {err ? <div className="ab-note warn voice-message">{err}</div> : null}
    </div>
  )
}
/** Breeze 云端额度：查余额、显示上次领取、手动领一次。 */

export function BreezeQuota({
  b,
  toast,
}: {
  b: any
  toast: (m: string, kind?: string) => void
}) {
  const [st, setSt] = useState(null)
  const [busy, setBusy] = useState('')
  const load = () =>
    get('/voice/breeze-status')
      .then((r) => setSt(r && r.ok !== false ? r : null))
      .catch(() => setSt(null))
  useEffect(() => {
    load()
  }, [b?.mode, b?.keySet, b?.emailSet, b?.autoClaim])
  const claim = async () => {
    setBusy('claim')
    try {
      const r = await post('/voice/breeze-claim', {})
      toast(r.message || (r.ok ? '领完了' : '没领到'), r.ok ? 'ok' : 'err')
      load()
    } catch (e) {
      toast(e.message, 'err')
    } finally {
      setBusy('')
    }
  }
  if (b?.mode === 'local')
    return (
      <div className="ab-muted ab-small">
        本地自建模式：不查额度，也不用登录。
      </div>
    )
  const when = st?.lastClaimAt ? new Date(st.lastClaimAt).toLocaleString() : ''
  return (
    <div className="ab-note voice-status">
      {st ? (
        [
          <div key="a">
            {st.online
              ? '云端在线' +
                (st.balance == null ? '' : '（额度 ' + st.balance + '）')
              : '云端离线' + (st.note ? '：' + st.note : '')}
          </div>,
          when ? (
            <div key="b" className="ab-muted ab-small">
              {'上次领取：' +
                when +
                (st.lastTier ? '（' + st.lastTier + '）' : '')}
            </div>
          ) : null,
          !st.emailSet ? (
            <div key="c" className="ab-muted ab-small">
              填了邮箱密码才能自动领每日额度。
            </div>
          ) : null,
        ]
      ) : (
        <div className="ab-muted ab-small">正在查额度…</div>
      )}
      <div key="btn" className="voice-status">
        <Btn small disabled={busy === 'claim' || !st?.emailSet} onClick={claim}>
          {busy === 'claim' ? '领取中…' : '领取今日额度'}
        </Btn>
      </div>
    </div>
  )
}

export function VolcanoVoice({ draft, setDraft }) {
  const f = useField(draft, setDraft)
  const [list, setList] = useState(null)
  const [pv, setPv] = useState({ src: '', busy: false, err: '' })
  useEffect(() => {
    get('/voice/volcano-voices')
      .then((r) => setList(r && r.voices ? r.voices : []))
      .catch(() => setList([]))
  }, [])
  const cv = draft.voice.volcano || {}
  const voices = list || []
  // 1.0 和 2.0 是两个产品：只开通了 2.0 的账号选 1.0 音色会报「模型没开通」，所以在选项里先标出来
  const opts = voices.map((v) => ({
    value: v.id,
    label: v.name,
    desc: [v.ver, v.scene || '通用场景', v.ver === '1.0' ? '要另开通 1.0' : '']
      .filter(Boolean)
      .join(' · '),
    group: v.group,
  }))
  // 面板里存着清单外的 id（自己从控制台复制的）时，也得能正常显示，别变成一个空格子
  if (list && cv.voiceType && !voices.some((v) => v.id === cv.voiceType)) {
    opts.unshift({
      value: cv.voiceType,
      label: cv.voiceType,
      desc: '自定义音色 id（不在预置清单里）',
      group: '自定义',
    })
  }
  const cur = voices.find((v) => v.id === cv.voiceType)
  // 选音色时把模型版本一起写掉：1.0 的音色配 2.0 的模型会直接报 speaker permission denied
  const pick = (id) => {
    const hit = voices.find((v) => v.id === id)
    setDraft(
      setPath(
        setPath(draft, 'voice.volcano.voiceType', id),
        'voice.volcano.resourceId',
        hit ? hit.resourceId : '',
      ),
    )
    setPv({ src: '', busy: false, err: '' })
  }
  // 试听用面板上现在这一份（Key 没保存也能听），不用先存配置
  const preview = async () => {
    setPv({ src: '', busy: true, err: '' })
    const r = await post('/voice/volcano-preview', {
      keyPool: draft.voice.keyPools?.volcano,
      apiKey: cv.apiKey || '',
      voiceType: cv.voiceType || '',
      resourceId: cv.resourceId || '',
      speedRatio: cv.speedRatio,
    })
    if (r && r.ok)
      setPv({
        src: 'data:' + r.mime + ';base64,' + r.data,
        busy: false,
        err: '',
      })
    // 后端还是老进程时，这个接口根本不存在，插件框架会统一回「模块没开」——别让人去翻「已安装」
    else if (r && r.moduleOff)
      setPv({
        src: '',
        busy: false,
        err: '试听接口还没生效：把 DeepSeek Harness 关掉重开一次，再回来点这个',
      })
    else setPv({ src: '', busy: false, err: (r && r.message) || '试听失败' })
  }
  return [
    <Row
      key="k"
      label="API Key"
      hint="火山控制台左侧「API Key」里那一串；只存在这台电脑上，存过就不再显示"
    >
      {f.text('voice.volcano.apiKey', {
        type: 'password',
        size: 'wide',
        placeholder: cv.apiKeySet
          ? '已保存（不改就留空）'
          : '粘进来就行，别的都不用填',
      })}
      <a
        key="open"
        className="ab-btn sm"
        href="https://console.volcengine.com/speech/new/setting/apikeys?projectName=default"
        target="_blank"
        rel="noreferrer"
      >
        获取 API Key
      </a>
    </Row>,
    <Row
      key="v"
      label="音色"
      hint={
        cur
          ? cur.ver + ' 音色，自动配 ' + cur.resourceId
          : '清单里没有的 id，直接填在配置里也能用'
      }
    >
      {list === null ? (
        <span className="ab-muted">正在读音色清单…</span>
      ) : voices.length ? (
        [
          <Select
            key="s"
            value={cv.voiceType || ''}
            options={opts}
            width={320}
            onChange={pick}
          />,
          <Btn key="b" small disabled={pv.busy} onClick={preview}>
            {pv.busy ? '念着呢…' : '试听这个'}
          </Btn>,
        ]
      ) : (
        <span className="ab-muted">
          没读到音色清单：把 DeepSeek Harness 关掉重开一次，再打开面板
        </span>
      )}
    </Row>,
    <Row key="s" label="语速" hint="1.0 是原速；拖动调整，范围 0.5～2.0">
      <Range
        min={0.5}
        max={2}
        step={0.05}
        value={Number(cv.speedRatio) || 1}
        fmt={(v) => Number(v).toFixed(2) + ' 倍'}
        onChange={(v) =>
          setDraft(setPath(draft, 'voice.volcano.speedRatio', Number(v)))
        }
      />
    </Row>,
    pv.err ? (
      <div key="e" className="ab-small voice-error">
        {pv.err}
      </div>
    ) : null,
    pv.src ? (
      <div key="a">
        <audio src={pv.src} controls autoPlay className="voice-player" />
      </div>
    ) : null,
    <div key="n" className="ab-muted ab-small">
      {voices.length
        ? '共 ' +
          voices.length +
          ' 个官方预置音色（2.0 ' +
          voices.filter((v) => v.ver === '2.0').length +
          ' 个，1.0 ' +
          voices.filter((v) => v.ver === '1.0').length +
          ' 个），版本跟着音色自动配。'
        : ''}
      还出不了声就看这两处：
      <a
        key="k2"
        href="https://console.volcengine.com/speech/new/setting/apikeys?projectName=default"
        target="_blank"
        rel="noreferrer"
      >
        API Key
      </a>
      （别的服务的 Key 不通用）、
      <a
        key="o2"
        href="https://console.volcengine.com/speech/app"
        target="_blank"
        rel="noreferrer"
      >
        开通管理
      </a>
      （新账号要在「语音合成大模型」那一项点开通，开通后等几分钟生效）。音色也要账号里开通过才能念，报「speaker
      permission denied」就换一个。
    </div>,
  ]
}
