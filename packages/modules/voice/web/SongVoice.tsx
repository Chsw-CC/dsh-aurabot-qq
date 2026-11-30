import * as React from 'react'
import { useState, useEffect } from '../../../../client/core/ui/react.ts'
import { get } from '../../../../client/core/api/api.ts'
import { Card, Row, useField } from '../../../../client/core/ui/ui.ts'

// 音调存的是 '+20Hz' 这种字符串，滑条要数字；合法范围 ±80Hz（再往上 edge-tts 服务端会夹）
const pitchNum = (s) => {
  const m = /^([+-]?\d+)Hz$/i.exec(String(s || ''))
  return m ? Math.max(-80, Math.min(80, Number(m[1]))) : 0
}

const pitchText = (n) => (n < 0 ? '-' : '+') + Math.abs(n) + 'Hz'

const pitchLabel = (n) =>
  n === 0 ? '正常（+0Hz）' : (n > 0 ? '+' : '') + n + ' Hz'

/** 语音条变声：用「翻唱」页导入的 RVC 音色模型（TTS 后接一层 RVC）。
 *  flat=true 时不再自带卡片外框（由外层的折叠卡提供），避免卡片套卡片。
 *  get('/voice/song-voices') 只在本组件挂载时发一次，所以外层折叠卡收起时不挂载 = 不发请求。 */

function VoiceSongModel({ draft, setDraft, flat }) {
  const [s, setS] = useState(null)
  const f = useField(draft, setDraft)
  useEffect(() => {
    get('/voice/song-voices')
      .then(setS)
      .catch(() => setS({ ok: false, voices: [], message: '没查到翻唱音色' }))
  }, [])
  const voices = (s && s.voices) || []
  const rows = [
    <Row
      key="v"
      label="翻唱音色"
      hint={
        s && s.available === false
          ? s.message || '翻唱环境还没装好，装好并导入音色后才能选'
          : '只列「翻唱」页导入过的 .pth 音色（带 index 的会标出来）'
      }
    >
      {f.select(
        'voice.songVoice',
        [
          { value: '', label: '不变声（TTS 原声）' },
          ...voices.map((v) => ({
            value: v.id,
            label: v.id + (v.hasIndex ? '（有 index）' : ''),
          })),
        ],
        { width: 280 },
      )}
    </Row>,
    <Row
      key="p"
      label="变调"
      hint="男声转女声可先试 +12 个半音，保留原调选 0。"
    >
      {f.num('voice.songPitch', { min: -24, max: 24 })}
      <span className="ab-muted">{' 半音'}</span>
    </Row>,
    <div key="n" className="ab-muted ab-small">
      {!s
        ? '正在查翻唱音色…'
        : s.available
          ? '变声要跑一次 RVC，会比普通语音慢几秒；单次变声失败会自动用原声。'
          : s.message ||
            '翻唱环境还没装好（面板「翻唱」页一键安装、导入音色后才能给语音条变声）'}
    </div>,
  ]
  if (flat) return <div>{rows}</div>
  return (
    <Card
      title="语音条变声（用翻唱音色）"
      desc="把ta说话的声音也换成「翻唱」页导入的 RVC 音色模型：先 TTS 念出来，再用同一个音色变声。默认不变声，直接用 TTS 原声；变声失败会自动回退原声，不影响发送。"
    >
      {rows}
    </Card>
  )
}

export { VoiceSongModel, pitchLabel, pitchNum, pitchText }
