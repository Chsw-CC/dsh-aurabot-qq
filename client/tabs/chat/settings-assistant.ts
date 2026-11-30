import { useState } from '../../core/ui/react.ts'
import { Btn, Card, h } from '../../core/ui/ui.ts'
import { get, post } from '../../core/api/api.ts'
import { ConnectGuide } from '../overview/bots.ts'

export function SettingsAssistant({ st, toast, refresh }) {
  const [input,setInput] = useState('')
  const [busy,setBusy] = useState(false)
  const [messages,setMessages] = useState([])
  const [proposal,setProposal] = useState(null)
  const [connection,setConnection] = useState(null)
  const [error,setError] = useState('')
  async function ask() {
    const instruction = input.trim()
    if (!instruction || busy) return
    setBusy(true); setError(''); setProposal(null); setConnection(null)
    try {
      const result = await post('/model/settings-assistant',{instruction,history:messages.slice(-2).flatMap(m=>[m.question,m.answer])})
      if (!result.ok) { setError(result.message); return }
      setInput('')
      setMessages(previous => [...previous,{question:instruction,answer:result.answer}].slice(-6))
      if (result.changes?.length) setProposal(result)
      if (result.connection) {
        const data = await get('/panel/adapters')
        if (!data.ok) { setError(data.message); return }
        setConnection({...result.connection,adapters:data.adapters})
      }
    } finally { setBusy(false) }
  }
  async function apply() {
    if (busy || !proposal) return
    const patch = { _assistantRevision:proposal.revision }
    for (const {path,value} of proposal.changes) {
      let node = patch
      for (const part of path.slice(0,-1)) node = node[part] ??= Object.create(null)
      node[path.at(-1)] = value
    }
    setBusy(true); setError('')
    try {
      const saved = await post('/save',patch)
      if (saved.ok === false) { setError(saved.message); return }
      const values = proposal.changes.map(c=>c.label+' → '+JSON.stringify(c.path.reduce((v,k)=>v?.[k],saved.config)))
      setMessages(previous => [...previous,{question:'已保存',answer:values.join('；')}])
      setProposal(null); await refresh()
    } finally { setBusy(false) }
  }
  return h(Card,{title:'AI 配置助手',desc:'询问当前设置，或描述想要的改动。接入机器人时，在本地连接表单填写密码和令牌。'},
    h('div',{className:'ab-grid'}, messages.map((m,i)=>h('div',{key:i},h('b',null,m.question),h('div',null,m.answer))),
      proposal && h('div',{className:'ab-note'},proposal.changes.map((c,i)=>h('div',{key:i},c.label+' → '+JSON.stringify(c.value))),
        h(Btn,{small:true,disabled:busy,onClick:apply},'应用这些修改')),
      connection && h(ConnectGuide,{key:connection.id,initialId:connection.id,initialPlatform:connection.platform,adapters:connection.adapters,st,toast,onDone:async()=>{setConnection(null);await refresh()}}),
      h('form',{className:'ab-grid',onSubmit:e=>{e.preventDefault();ask()}},
        h('input',{className:'ab-input',value:input,maxLength:2000,'aria-label':'向配置助手提问',placeholder:'例如：把私聊基础停顿改为 4 秒',onChange:e=>setInput(e.target.value)}),
        h('div',null,h('button',{className:'ab-btn',type:'submit',disabled:busy||!input.trim()},busy?'处理中…':'发送'))),
      error && h('p',{role:'alert',className:'ab-note err'},error)))
}
