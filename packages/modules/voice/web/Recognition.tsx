import React, { useState, useEffect } from '../../../../client/core/ui/react.ts'
import { get, post } from '../../../../client/core/api/api.ts'
import { Btn, Card, Row, cx, useField } from '../../../../client/core/ui/ui.ts'

/** 语音识别：作为「语音」页的「听语音」子视图渲染（不再单独占页签）。 */

export function Asr({ draft, setDraft, toast, go }) {
  const f = useField(draft, setDraft)
  const provider = draft.voice.asrApi?.provider
  const community = provider === 'modelscope' || provider === 'huggingface'
  return (
    <div className="ab-grid">
      <Card
        title="听语音（语音转文字）"
        right={f.sw('voice.asr')}
        desc="别人发来的语音会先转成文字再交给ta：本地接口 → 平台自带转文字 → 云端识别（可选）→ DSH 自带识别。任何一层失败都会继续试下一层。"
      >
        <Row
          label="云端识别"
          hint="可选；不选就维持原来的顺序（本地 → 平台 → DSH）"
        >
          {f.select(
            'voice.asrApi.provider',
            [
              { value: 'modelscope', label: '魔搭社区（Hugging Face 备用）' },
              { value: 'huggingface', label: 'Hugging Face · SenseVoice' },
              { value: '', label: '不用云端识别' },
              { value: 'siliconflow', label: '硅基流动' },
              { value: 'openai', label: 'OpenAI' },
              { value: 'custom', label: '自定义 OpenAI 兼容' },
            ],
            { width: 220 },
          )}
        </Row>
        {provider === 'modelscope' && <Row label="ModelScope Token" hint="填写后优先发往魔搭；留空或魔搭调用失败时，录音会发往 Hugging Face 公共空间。">
          {f.text('voice.asrApi.modelscopeToken', { type: 'password', placeholder: '可留空' })}
        </Row>}
        {provider === 'huggingface' && <p className="ab-note">录音将发往 Hugging Face 的 SenseVoice 公共空间，无需密钥。</p>}
        {provider
          ? [
              !community && <Row
                key="u"
                label="服务地址"
                hint="只填到 /v1，不要带 /audio/transcriptions；留空用预置：硅基 https://api.siliconflow.cn/v1；OpenAI https://api.openai.com/v1"
              >
                {f.text('voice.asrApi.baseUrl', {
                  size: 'wide',
                  placeholder:
                    draft.voice.asrApi.provider === 'siliconflow'
                      ? 'https://api.siliconflow.cn/v1'
                      : draft.voice.asrApi.provider === 'openai'
                        ? 'https://api.openai.com/v1'
                        : 'http://127.0.0.1:8000/v1',
                })}
              </Row>,
              !community && <Row
                key="m"
                label="模型"
                hint="留空用预置：硅基 FunAudioLLM/SenseVoiceSmall；OpenAI whisper-1。换 XingChenASR 要带完整 ID：XingChenAGI/XingChenASR-V3.2-Ultra"
              >
                {f.text('voice.asrApi.model', {
                  size: 'wide',
                  placeholder:
                    draft.voice.asrApi.provider === 'siliconflow'
                      ? 'FunAudioLLM/SenseVoiceSmall'
                      : draft.voice.asrApi.provider === 'openai'
                        ? 'whisper-1'
                        : 'whisper-1',
                })}
              </Row>,
              !community && <Row
                key="k"
                label="API Key"
                hint="使用本地服务时可留空"
              >
                {f.text('voice.asrApi.apiKey', {
                  type: 'password',
                  placeholder: '没有就留空',
                })}
              </Row>,
              <Row
                key="l"
                label="语言"
                hint="可留空；只对支持 language 的模型有效"
              >
                {f.text('voice.asrApi.language', { placeholder: 'zh' })}
              </Row>,
              <Row
                key="p"
                label="先用谁"
                hint="平台自带通常 1~2 秒；硅基 SenseVoice 实测约 14 秒，建议先用平台"
              >
                {f.select(
                  'voice.asrApi.prefer',
                  [
                    { value: 'platform', label: '先用平台自带（推荐）' },
                    { value: 'cloud', label: '先云端识别' },
                  ],
                  { width: 220 },
                )}
              </Row>,
              <Row
                key="t"
                label="测试"
                hint="先用内置语音念一句，再交给云端识别；用当前页面设置，没保存也生效"
              >
                <Btn
                  small
                  onClick={async () => {
                    toast('正在合成并识别，可能要十几秒…')
                    const r = await post('/voice/asr-provider-test', {
                      text: '今天想吃白米饭',
                      voice: draft.voice,
                    })
                    toast(
                      r.ok
                        ? '念的是「' + r.said + '」，听成了「' + r.heard + '」'
                        : r.message,
                    )
                  }}
                >
                  测试云端识别
                </Btn>
              </Row>,
            ]
          : null}
        <AsrStatus toast={toast} />
        <Btn small onClick={() => go('ext:asr')}>
          打开语音识别插件
        </Btn>
      </Card>
    </div>
  )
}

function AsrStatus({ toast }) {
  const [s, setS] = useState(null)
  const load = () => get('/voice/asr-status').then(setS)
  useEffect(() => {
    load()
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [])
  const phase =
    s && s.enabled
      ? {
          ready: '已就绪',
          standby: '已就绪（休眠中）',
          idle: '还没下载模型',
          preparing: '正在下载模型…',
          downloading: '正在下载模型…',
          failed: '下载失败',
        }[s.phase] || s.phase
      : null
  return (
    <div className="ab-flex">
      <span className="ab-pill">
        <i
          className={cx(
            'ab-dot',
            s && s.enabled && ['ready', 'standby'].includes(s.phase)
              ? 'ok'
              : s && s.enabled
                ? 'warn'
                : '',
          )}
        />
        {s === null
          ? '查询中…'
          : s.enabled
            ? 'DSH 识别：' + phase
            : 'DSH 识别：没开启（DSH「插件」→「语音输入」）'}
      </span>
      {s && s.enabled && !['ready', 'standby'].includes(s.phase) ? (
        <Btn
          small
          onClick={async () => {
            const r = await post('/voice/asr-prepare')
            toast(r.message)
            load()
          }}
        >
          下载识别模型
        </Btn>
      ) : null}
      {s && s.enabled && ['ready', 'standby'].includes(s.phase) ? (
        <Btn
          small
          onClick={async () => {
            toast('正在测试…')
            const r = await post('/voice/asr-test', { text: '今天想吃白米饭' })
            toast(
              r.ok
                ? '念的是「' + r.said + '」，听成了「' + r.heard + '」'
                : r.message,
            )
          }}
        >
          测试一下
        </Btn>
      ) : null}
    </div>
  )
}
