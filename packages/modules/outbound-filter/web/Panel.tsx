import * as React from 'react'
import { useEffect, useRef, useState } from 'react'
import styles from './panel.css'
import { post } from '../../../../client/core/api/api.ts'
import { Btn } from '../../../../client/core/ui/ui.ts'

const workerSource = `onmessage = ({ data: { patterns, text } }) => {
  try {
    const regex = patterns.map(p => p && new RegExp(p, 'iu'))
    const index = regex.findIndex(r => r && (r.test(text) || r.test(text.normalize('NFKC'))))
    postMessage(index < 0 ? '未命中规则' : '命中第 ' + (index + 1) + ' 条规则')
  } catch { postMessage('有无效规则，发送会暂停') }
}`

export function RegexTools({
  patterns,
  append,
}: {
  patterns: string[]
  append(rule: string): void
}) {
  const [sample, setSample] = useState('')
  const [result, setResult] = useState('')
  const [instruction, setInstruction] = useState('')
  const [suggestion, setSuggestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const worker = useRef<(() => void) | null>(null)
  const cancel = () => {
    if (worker.current) {
      worker.current()
      worker.current = null
    }
  }
  useEffect(() => {
    setResult('')
    cancel()
    return cancel
  }, [sample, JSON.stringify(patterns)])
  const test = () => {
    cancel()
    const url = URL.createObjectURL(
      new Blob([workerSource], { type: 'text/javascript' }),
    )
    const proc = new Worker(url)
    const finish = (note) => {
      cancel()
      setResult(note)
    }
    const timer = window.setTimeout(() => finish('测试超时，请简化表达式'), 700)
    worker.current = () => {
      clearTimeout(timer)
      proc.terminate()
      URL.revokeObjectURL(url)
    }
    proc.onmessage = (event) => finish(event.data)
    proc.onerror = () => finish('无法运行本地测试')
    proc.postMessage({ patterns, text: sample })
  }
  const generate = async () => {
    setBusy(true)
    setError('')
    setSuggestion('')
    try {
      const r = await post('/model/regex', { instruction })
      if (!r.ok) throw Error(r.message || '生成失败')
      setSuggestion(r.source)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="ab-grid ab-regex-panel">
      <style>{styles}</style>
      <form
        className="ab-flex"
        onSubmit={(event) => {
          event.preventDefault()
          if (sample) test()
        }}
      >
        <label className="ab-label">
          <b>测试出站内容</b>
          <input
            className="ab-input"
            type="search"
            placeholder="输入待检查的文本，仅在浏览器中测试"
            value={sample}
            data-empty={!sample || undefined}
            maxLength={8000}
            onChange={(e) => setSample(e.target.value)}
          />
        </label>
        <button type="submit" className="ab-btn" disabled={!sample}>
          测试匹配
        </button>
      </form>
      {result && <span role="status">{result}</span>}
      <details open>
        <summary>AI 编写规则</summary>
        <textarea
          className="ab-textarea"
          rows={2}
          maxLength={1200}
          value={instruction}
          data-empty={!instruction || undefined}
          disabled={busy}
          aria-label="描述匹配条件"
          placeholder="例如：匹配独占一行的四至五位数字"
          onChange={(e) => setInstruction(e.target.value)}
        />
        <Btn small disabled={busy || !instruction.trim()} onClick={generate}>
          {busy ? '生成中…' : '生成规则'}
        </Btn>
        {error && <p role="alert">{error}</p>}
        {suggestion && (
          <div className="ab-flex">
            <code>{suggestion}</code>
            <Btn
              small
              onClick={() => {
                append(suggestion)
                setSuggestion('')
              }}
            >
              添加到草稿
            </Btn>
          </div>
        )}
      </details>
    </div>
  )
}
