import React, { useState } from '../../../../client/core/ui/react.ts'
import { post } from '../../../../client/core/api/api.ts'
import { setPath } from '../../../../client/core/ui/format.ts'
import { Btn, Card, Row, cx, useField } from '../../../../client/core/ui/ui.ts'
import { VoiceSongModel } from './SongVoice.tsx'
import { VoiceEngineChoices } from './EngineChoices.tsx'
import { VOICE_SERVICES, VoiceServices } from './Services.tsx'
import { Asr } from './Recognition.tsx'
import styles from './panel.css'

function Voice({ st, draft, setDraft, toast, reload, configure }) {
  const f = useField(draft, setDraft)
  const voiceDirty =
    Boolean(st && st.config) &&
    JSON.stringify(draft.voice) !== JSON.stringify(st.config.voice)
  const [txt, setTxt] = useState('晚安啦，今天也辛苦了，明天见～')
  const [src, setSrc] = useState('')
  const source = draft.voice.engine === 'auto' ? 'edge' : draft.voice.engine
  const engineOptions = [
    {
      value: 'auto',
      label: '自动',
      desc: '先用微软在线语音，不可用时用 Windows 声音',
    },
    {
      value: 'edge',
      label: '微软 edge-tts',
      desc: st.voice.edgeInstalled
        ? '在线，音色自然（已装好）'
        : '在线，音色自然（还没装）',
    },
    {
      value: 'cosyvoice',
      label: '本地 CosyVoice',
      desc: '自己部署的 CosyVoice 服务，可克隆音色',
    },
    {
      value: 'gptsovits',
      label: '本地 GPT-SoVITS',
      desc: '用自己准备的录音定音色',
    },
    {
      value: 'volcano',
      label: '豆包语音（火山）',
      desc: '只填 API Key，选个音色就行',
    },
    {
      value: 'fish-free',
      label: 'Fish Audio',
      desc: 'S2.1 Pro Free，可选音色',
    },
    {
      value: 'breeze',
      label: 'Breeze 语音',
      desc: 'BreezeBlue 云端或自建，填 Key + 音色 id',
    },
    {
      value: 'minimax',
      label: 'MiniMax 语音',
      desc: '在线，音色多，支持自定义音色和情绪',
    },
    { value: 'http', label: '其他 HTTP 接口', desc: '任意返回音频的地址' },
    { value: 'windows', label: 'Windows 自带', desc: '离线可用，机械感重一些' },
  ]
  return (
    <div className="ab-grid">
      <Card
        title="说话（文字转语音）"
        right={f.sw('voice.enabled', { title: '允许发送语音' })}
        desc="选好声音可以先试听，保存后用于聊天。"
      >
        {voiceDirty ? (
          <div className="ab-note">有未保存的改动，聊天仍使用之前的声音。</div>
        ) : null}
        <div className="voice-engines">
          <VoiceEngineChoices
            options={engineOptions}
            value={draft.voice.engine}
            active={
              draft.voice.enabled !== false &&
              st?.config?.voice?.enabled !== false &&
              st?.config?.voice
                ? st.config.voice.engine
                : ''
            }
            onChange={(v) => setDraft(setPath(draft, 'voice.engine', v))}
            toast={toast}
          />
        </div>
        {VOICE_SERVICES[source] ? (
          <Btn small onClick={() => configure(source)}>
            {'配置 ' + VOICE_SERVICES[source]}
          </Btn>
        ) : null}
        <Row label="试听" hint="试听当前选择，不用先保存。">
          <input
            className="ab-input"
            aria-label="试听文字"
            value={txt}
            onChange={(e) => setTxt(e.target.value)}
          />
          <Btn
            small
            onClick={async () => {
              setSrc('')
              const r = await post('/voice/test', {
                text: txt,
                voice: draft.voice,
              })
              if (r.ok) setSrc('data:' + r.mime + ';base64,' + r.data)
              else toast(r.message)
            }}
          >
            播放试听
          </Btn>
          {src ? (
            <audio
              key={src}
              src={src}
              controls
              autoPlay
              className="voice-player"
            />
          ) : null}
        </Row>
      </Card>
      <Card title="什么时候发语音" collapsible>
        <Row label="短回复变语音的概率">{f.percent('voice.autoChance')}</Row>
        <Row label="多短算短回复">
          {f.range('voice.autoMaxChars', 10, 200, 5, (v) => v + ' 字')}
        </Row>
        <Row
          label="表情和语音分开发"
          hint="开启后，表情会作为文字另发；关闭后跳过表情。"
        >
          {f.sw('voice.emojiSeparate')}
        </Row>
      </Card>
      <Card
        title="语音条变声（用翻唱音色）"
        desc="选用已导入的翻唱音色。不选就保留原声。"
        collapsible
      >
        <VoiceSongModel draft={draft} setDraft={setDraft} flat />
      </Card>
    </div>
  )
}

/**
 * 语音页外壳：发语音 / 听语音 / 扩展服务三个子视图共用一个页签。
 * 关键约束：听语音（Asr）只在 view==='listen' 时挂载——不挂载即不发请求、不跑轮询。
 */

export function VoiceTab({
  voiceView,
  setVoiceView,
  st,
  draft,
  setDraft,
  toast,
  reload,
  go,
  extensions = [],
}) {
  const [service, setService] = useState('fish-free')
  const configure = (id) => {
    setService(id)
    setVoiceView('services')
  }
  const seg = (
    <div className="ab-seg" role="tablist" aria-label="语音子视图">
      <button
        type="button"
        role="tab"
        aria-selected={voiceView === 'send'}
        className={cx(voiceView === 'send' && 'on')}
        onClick={() => setVoiceView('send')}
      >
        发语音
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={voiceView === 'listen'}
        className={cx(voiceView === 'listen' && 'on')}
        onClick={() => setVoiceView('listen')}
      >
        听语音
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={voiceView === 'services'}
        className={cx(voiceView === 'services' && 'on')}
        onClick={() => setVoiceView('services')}
      >
        扩展服务
      </button>
    </div>
  )
  return (
    <div className="ab-voice-panel">
      <style>{styles}</style>
      <div className="ab-flex voice-tabs">
        {seg}
        <Btn small kind="ghost" onClick={() => go('ext:asr')}>
          语音识别设置
        </Btn>
      </div>
      {voiceView === 'listen' ? (
        <Asr draft={draft} setDraft={setDraft} toast={toast} go={go} />
      ) : voiceView === 'services' ? (
        <VoiceServices
          selected={service}
          onSelect={setService}
          extensions={extensions}
          st={st}
          draft={draft}
          setDraft={setDraft}
          toast={toast}
          reload={reload}
        />
      ) : (
        <Voice
          st={st}
          draft={draft}
          setDraft={setDraft}
          toast={toast}
          reload={reload}
          configure={configure}
        />
      )}
    </div>
  )
}
