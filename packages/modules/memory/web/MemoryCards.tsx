import React from '../../../../client/core/ui/react.ts'
import { useState, useEffect } from '../../../../client/core/ui/react.ts'
import { usePersonApi } from './person-api.ts'
import { Btn } from '../../../../client/core/ui/ui.ts'

function StyleEditor({ k, label, list, toast, onSaved }) {
  const { post } = usePersonApi()
  const [text, setText] = useState(list.join('\n'))
  useEffect(() => setText(list.join('\n')), [list.join('\n')])
  const changed = text !== list.join('\n')
  return (
    <div style={{ marginTop: 8 }}>
      <div className="ab-flex" style={{ marginBottom: 4 }}>
        <span className="ab-small" style={{ color: 'var(--ab-sub)' }}>
          {label}
        </span>
        <div className="ab-spacer" />
        {changed ? (
          <Btn
            small
            kind="primary"
            onClick={async () => {
              const r = await post('/style/save', { key: k, list: text.split('\n') })
              toast(r.message, r.ok ? 'ok' : 'err')
              if (r.ok) onSaved()
            }}
          >
            保存
          </Btn>
        ) : null}
      </div>
      <textarea
        className="ab-textarea"
        style={{ minHeight: 50, fontFamily: 'inherit' }}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="一行一条，例如：消息很短，常一句话分几条发"
      />
    </div>
  )
}

function InsightCard({ p, toast, onSaved, style }) {
  const { post } = usePersonApi()
  const saved = p.list.map((x) => x.text).join('\n')
  const [text, setText] = useState(saved)
  useEffect(() => setText(saved), [saved])
  const changed = text !== saved
  return (
    <div>
      <div className="ab-flex" style={{ marginBottom: 6 }}>
        <span className="ab-small" style={{ color: 'var(--ab-sub)' }}>
          {'相处经验 ' + p.list.length + ' 条'}
        </span>
        <div className="ab-spacer" />
        {changed ? (
          <Btn
            small
            kind="primary"
            onClick={async () => {
              const r = await post('/insights/save', { key: p.key, list: text.split('\n') })
              toast(r.message, r.ok ? 'ok' : 'err')
              if (r.ok) onSaved()
            }}
          >
            保存
          </Btn>
        ) : null}
      </div>
      <textarea
        className="ab-textarea"
        style={{ minHeight: 70, fontFamily: 'inherit' }}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="一行一条经验"
      />
      <StyleEditor
        k={p.key}
        label="学到的说话习惯"
        list={style || []}
        toast={toast}
        onSaved={onSaved}
      />
    </div>
  )
}

export { StyleEditor, InsightCard }
