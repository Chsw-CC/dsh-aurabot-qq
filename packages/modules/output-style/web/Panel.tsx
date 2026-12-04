import React, { useState } from '../../../../client/core/ui/react.ts'
import { Card, Row, Select, Switch } from '../../../../client/core/ui/ui.ts'
import { toneSettings, type ToneSettings } from '../settings.ts'
import { maxDraftLength, rewriteDraft } from '../tone/draft.ts'
import { OutboundPolicy } from './OutboundPolicy.tsx'
import { MemeWiki } from './MemeWiki.tsx'

const levels = [
  { value: 'light', label: '轻' }, { value: 'normal', label: '中' }, { value: 'max', label: '强' },
] as const

export function OutputStyle({ draft, setDraft, toast }) {
  const [sample, setSample] = useState('')
  const saved = draft.ext?.['output-style'] || {}
  const tone = toneSettings(saved)
  const change = (patch: Partial<ToneSettings> & { memeWikiEnabled?: boolean }) => setDraft(current => ({
    ...current, ext: { ...current.ext, 'output-style': { ...current.ext?.['output-style'], ...patch } },
  }))
  return <div className="ab-grid">
    <OutboundPolicy toast={toast} />
    <Card title="去掉模型的人机味" desc="调整闲聊时的语气。模型可以检查草稿中的套话、润色措辞，再决定如何回复。"
      right={<Switch on={tone.toneEnabled} title="去掉模型的人机味" onChange={toneEnabled => change({ toneEnabled })} />}>
      {tone.toneEnabled && <>
        <Row label="口语强度"><Select value={tone.strength} options={[...levels]} onChange={strength => change({ strength })} /></Row>
        <Row label="语气修饰" hint="控制草稿中「也」「好像」等词的使用频率。"><Select value={tone.marks}
          options={[{ value: 'off' as const, label: '关' }, ...levels]} onChange={marks => change({ marks })} /></Row>
        <Row label="修正草稿语病"><Switch on={tone.grammar} title="修正草稿语病" onChange={grammar => change({ grammar })} /></Row>
        <Row label="随机种子" hint="同一段草稿和种子会得到相同的预览。"><input type="number" className="ab-input" aria-label="随机种子" value={tone.seed}
          onChange={event => { const seed = event.currentTarget.valueAsNumber; if (Number.isSafeInteger(seed)) change({ seed }) }} /></Row>
        <Row label="草稿预览"><textarea className="ab-input" aria-label="输入预览草稿" placeholder="输入一段中文闲聊草稿" value={sample}
          maxLength={maxDraftLength} onChange={event => setSample(event.currentTarget.value)} /></Row>
        {sample && <p className="ab-note" aria-label="润色结果" style={{ whiteSpace: 'pre-wrap' }}>{rewriteDraft(sample, tone)}</p>}
      </>}
    </Card>
    <MemeWiki enabled={saved.memeWikiEnabled === true} onChange={memeWikiEnabled => change({ memeWikiEnabled })} />
  </div>
}
