import { useEffect, useRef, useState } from '../../core/ui/react.ts'
import { post } from '../../core/api/api.ts'
import { Btn, h } from '../../core/ui/ui.ts'

const workerSource = `onmessage = ({ data: { patterns, text } }) => {
  try {
    const regex = patterns.map(p => p && new RegExp(p, 'iu'))
    const index = regex.findIndex(r => r && (r.test(text) || r.test(text.normalize('NFKC'))))
    postMessage(index < 0 ? '未命中规则' : '命中第 ' + (index + 1) + ' 条规则')
  } catch { postMessage('有无效规则，发送会暂停') }
}`

export function RegexTools({ patterns, append }) {
  const [sample, setSample] = useState('')
  const [result, setResult] = useState('')
  const [instruction, setInstruction] = useState('')
  const [suggestion, setSuggestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const worker = useRef(null)
  const cancel = () => { if (worker.current) { worker.current(); worker.current = null } }
  useEffect(() => { setResult(''); cancel(); return cancel }, [sample, JSON.stringify(patterns)])
  const test = () => {
    cancel()
    const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
    const proc = new Worker(url)
    const finish = note => { cancel(); setResult(note) }
    const timer = window.setTimeout(() => finish('测试超时，请简化表达式'), 700)
    worker.current = () => { clearTimeout(timer); proc.terminate(); URL.revokeObjectURL(url) }
    proc.onmessage = event => finish(event.data)
    proc.onerror = () => finish('无法运行本地测试')
    proc.postMessage({ patterns, text: sample })
  }
  const generate = async () => {
    setBusy(true); setError(''); setSuggestion('')
    try {
      const r = await post('/model/regex', { instruction })
      if (!r.ok) throw Error(r.message || '生成失败')
      setSuggestion(r.source)
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  return h('div', { className: 'ab-grid' },
    h('form', { className: 'ab-flex', onSubmit: event => { event.preventDefault(); if (sample) test() } },
      h('label', { className: 'ab-label', style: { flex: '1 1 220px', minWidth: 0 } }, h('b', null, '测试出站内容'),
        h('input', { className: 'ab-input', style: { width: '100%', marginTop: 6 }, type: 'search', placeholder: '输入待检查的文本，仅在浏览器中测试', value: sample, maxLength: 8000, onChange: e => setSample(e.target.value) })),
      h('button', { type: 'submit', className: 'ab-btn', style: { alignSelf: 'end' }, disabled: !sample }, '测试匹配')),
    result && h('span', { role: 'status' }, result),
    h('details', { open: true }, h('summary', null, 'AI 编写规则'),
      h('textarea', { className: 'ab-textarea', rows: 2, maxLength: 1200, value: instruction, disabled: busy, 'aria-label': '描述匹配条件', placeholder: '例如：匹配独占一行的四至五位数字', onChange: e => setInstruction(e.target.value) }),
      h(Btn, { small: true, disabled: busy || !instruction.trim(), onClick: generate }, busy ? '生成中…' : '生成规则'),
      error && h('p', { role: 'alert' }, error), suggestion && h('div', { className: 'ab-flex' }, h('code', null, suggestion),
        h(Btn, { small: true, onClick: () => { append(suggestion); setSuggestion('') } }, '添加到草稿'))))
}
