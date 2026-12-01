import React from '../../../core/ui/react.ts'
import { useState, useEffect } from '../../../core/ui/react.ts'
import { get, post } from '../../../core/api/api.ts'
import { copy } from '../../../core/ui/format.ts'
import { Btn, Card, Empty, Row, useField } from '../../../core/ui/ui.ts'
import { ScriptTakeover } from '../../../core/ui/script-takeover.ts'
import styles from './panel.css'
function LocalApi({ draft, setDraft, toast }) {
  const f = useField(draft, setDraft)
  const [st, setSt] = useState(null)
  const [busy, setBusy] = useState('')
  const [img, setImg] = useState('')
  const load = () => get('/local/status').then(setSt)
  useEffect(() => {
    load()
  }, [])
  const act = async (path, slot, label) => {
    setBusy(slot + label)
    const r = await post(path, { slot })
    setBusy('')
    toast(r.message, r.ok ? 'ok' : 'err')
    if (r.image) setImg(r.image)
    load()
  }
  return (
    <div className="ab-grid">
      <style>{styles}</style>
      <Card
        title="本地接口"
        desc="想用自己电脑上的模型或服务（GPT-SoVITS 语音、SD WebUI / ComfyUI 画图、自己训练的 so-vits-svc 音色、本地语音识别……）？在这里生成一个脚本模板，照注释改，或者点「复制给 DSH 的话」粘给 DSH，让它帮你改。脚本放在插件数据目录的 local 文件夹里，插件升级不会覆盖；改完保存就生效，不用重启。每一项要打开开关才会用，开启后优先调用本地脚本，执行结果和错误显示在对应项目下。"
      >
        <div className="ab-flex">
          <code className="ab-small ab-script-directory">{st ? st.dir : '…'}</code>
          <Btn small disabled={!st?.dir} onClick={() => copy(st.dir, toast)}>
            复制目录
          </Btn>
          <Btn small onClick={() => post('/local/open').then((r) => toast(r.message))}>
            打开文件夹
          </Btn>
        </div>
      </Card>
      <Card className="ab-path-settings" title="媒体工具">
        <Row
          label="FFmpeg 路径"
          hint={
            st
              ? (st.ffmpeg && '已加载 · ' + st.ffmpeg) ||
                '未找到 FFmpeg。请安装后加入 PATH，或填入可执行文件的完整路径。'
              : '留空时使用 PATH 中的 ffmpeg'
          }
        >
          <div className="ab-flex">
            {f.text('local.ffmpegPath', { id: 'ab-ffmpeg-path' })}
            <Btn
              small
              disabled={!draft.local.ffmpegPath && !st?.ffmpeg}
              onClick={() => copy(draft.local.ffmpegPath || st.ffmpeg, toast)}
            >
              复制路径
            </Btn>
          </div>
        </Row>
      </Card>
      {!st ? (
        <Empty icon="⏳" text="加载中…" />
      ) : (
        st.list.map((x) => (
          <Card key={x.slot} title={x.title + '（' + (x.provider || x.file) + '）'} right={f.sw('local.' + x.slot)}>
            <div className="ab-flex" style={{ marginBottom: 8 }}>
              <span className="ab-small" style={{ color: x.active ? 'var(--ab-ok)' : 'var(--ab-muted)' }}>
                {x.provider ? (x.active ? '当前由 ' + x.provider + ' 提供' : '开启后使用 ' + x.provider) : x.active && !x.exists ? (
                  '等待配置本地脚本'
                ) : x.active ? (
                  <ScriptTakeover script={x} />
                ) : !x.exists ? (
                  '还没有这个脚本'
                ) : !x.enabled ? (
                  '脚本已经有了，开关没开（用内置方式）'
                ) : (
                  '用内置方式'
                )}
              </span>
              {x.last ? (
                <span className="ab-small" style={{ color: x.last.ok ? 'var(--ab-ok)' : 'var(--ab-err)' }}>
                  {' · 上次' + (x.last.ok ? '成功，' + x.last.message : '出错：' + x.last.message)}
                </span>
              ) : null}
            </div>
            <div className="ab-flex">
              {x.exists || x.provider ? null : (
                <Btn
                  small
                  kind="primary"
                  disabled={!!busy}
                  onClick={() => act('/local/template', x.slot, 't')}
                >
                  生成模板
                </Btn>
              )}
              {!x.provider && <Btn
                small
                onClick={() => {
                  navigator.clipboard.writeText(x.prompt)
                  toast('复制好了，粘给 DSH，再把【】里那句换成你的情况', 'ok')
                }}
              >
                复制给 DSH 的话
              </Btn>}
              {(x.provider ? x.active : x.exists) && (x.slot === 'tts' || x.slot === 'image') ? (
                <Btn small disabled={!!busy} onClick={() => act('/local/test', x.slot, 'x')}>
                  {busy === x.slot + 'x' ? '正在试…' : '试一下'}
                </Btn>
              ) : null}
            </div>
            {x.slot === 'video' ? (
              <Row label="最多等多久" hint="超过设定时长仍未生成时，结束本次请求。">
                {f.num('local.videoTimeoutMin', { min: 1 })}
                <span className="ab-muted">分钟</span>
              </Row>
            ) : null}
            {x.slot === 'image' && img ? (
              <img
                src={'data:image/png;base64,' + img}
                style={{ marginTop: 10, maxWidth: 240, borderRadius: 8 }}
              />
            ) : null}
          </Card>
        ))
      )}
    </div>
  )
}

export { LocalApi }
