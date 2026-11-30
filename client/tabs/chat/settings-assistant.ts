import { useState } from '../../core/ui/react.ts'
import { Btn, Card, h } from '../../core/ui/ui.ts'
import { get, post } from '../../core/api/api.ts'
import { ConnectGuide } from '../overview/bots.ts'

export function SettingsAssistant({ st, toast, refresh }) {
  const [parameters,setParameters] = useState('')
  const [input,setInput] = useState('')
  const [busy,setBusy] = useState(false)
  const [messages,setMessages] = useState([])
  const [proposal,setProposal] = useState(null)
  const [connection,setConnection] = useState(null)
  const [error,setError] = useState('')
  async function ask(execute = false) {
    const instruction = input.trim()
    if (!instruction || busy) return
    setBusy(true); setError(''); setProposal(null); setConnection(null)
    try {
      const result = await post('/model/settings-assistant',{instruction,history:messages.slice(-2).flatMap(m=>[m.question,m.answer])})
      if (!result.ok) { setError(result.message); return }
      setInput('')
      setMessages(previous => [...previous,{question:instruction,answer:result.answer}].slice(-6))
      if (result.changes?.length) {
        if (execute) { if (!await persist(result)) return }
        else setProposal(result)
      }
      if (result.connection) {
        const data = await get('/panel/adapters')
        if (!data.ok) { setError(data.message); return }
        const adapter = data.adapters.find(a=>a.id===result.connection.id)
        if (!adapter) { setError('该适配器已移除，请重试'); return }
        const initialSettings: Record<string, any> = {}
        for (const line of parameters.split(/\r?\n/).filter(s=>s.trim())) {
          const pair = /^\s*([^=:：]+?)\s*[=:：]\s*(.+)$/.exec(line)
          const field = pair && adapter.fields.find(f=>[f.key,f.label].some(name=>name && name.toLowerCase()===pair[1].toLowerCase()))
          if (!field) { setError('连接参数需使用此适配器的字段名，或清空参数后使用表单。可填：'+adapter.fields.map(f=>f.label || f.key).join('、')); return }
          if (field.type==='number' && !Number.isFinite(Number(pair[2]))) { setError('请输入数字：'+field.label); return }
          if (field.type==='boolean' && !['true','false'].includes(pair[2])) { setError('请填写 true 或 false：'+field.label); return }
          initialSettings[field.key] = field.type==='number' ? Number(pair[2]) : field.type==='boolean' ? pair[2]==='true' : pair[2]
        }
        if (execute && adapter.id === 'adapter-satori' && initialSettings.endpoint && !initialSettings.selfId) {
          const found = await post('/panel/satori/logins', {endpoint:initialSettings.endpoint,token:initialSettings.token})
          const candidates = (found.logins || []).filter(bot=>result.connection.platform !== 'qq' || ['qq','onebot'].includes(bot.platform))
          if (candidates.length === 1) Object.assign(initialSettings,{selfId:candidates[0].selfId,loginPlatform:candidates[0].platform})
        }
        setParameters('')
        setConnection({...result.connection,adapters:data.adapters,initialSettings,autoCreate:execute && Object.keys(initialSettings).length>0})
      }
    } finally { setBusy(false) }
  }
  async function persist(plan) {
    const patch = { _assistantRevision:plan.revision }
    for (const {path,value} of plan.changes) {
      let node = patch
      for (const part of path.slice(0,-1)) node = node[part] ??= Object.create(null)
      node[path.at(-1)] = value
    }
    const saved = await post('/save',patch)
    if (saved.ok === false) { setError(saved.message); return false }
    const values = plan.changes.map(c=>c.label+' → '+JSON.stringify(c.path.reduce((v,k)=>v?.[k],saved.config)))
    setMessages(previous => [...previous,{question:'已保存',answer:values.join('；')}])
    setProposal(null); await refresh()
    return true
  }
  async function apply() {
    if (!proposal || busy) return
    setBusy(true); setError('')
    try { await persist(proposal) } finally { setBusy(false) }
  }
  return h(Card,{title:'AI 配置助手',desc:'询问当前设置，或描述想要的改动。接入机器人时，在本地连接表单填写密码和令牌。'},
    h('div',{className:'ab-grid'}, messages.map((m,i)=>h('div',{key:i},h('b',null,m.question),h('div',null,m.answer))),
      proposal && h('div',{className:'ab-note'},proposal.changes.map((c,i)=>h('div',{key:i},c.label+' → '+JSON.stringify(c.value))),
        h(Btn,{small:true,disabled:busy,onClick:apply},'应用这些修改')),
      connection && h(ConnectGuide,{key:connection.id,initialId:connection.id,initialPlatform:connection.platform,initialSettings:connection.initialSettings,assisted:true,autoCreate:connection.autoCreate,adapters:connection.adapters,st,toast,onDone:async()=>{setConnection(null);await refresh()}}),
      h('form',{className:'ab-grid',onSubmit:e=>{e.preventDefault();ask(e.nativeEvent.submitter?.value==='execute')}},
        h('input',{className:'ab-input',value:input,maxLength:2000,'aria-label':'向配置助手提问',placeholder:'例如：关闭戳一戳触发的 AI 回复',onChange:e=>setInput(e.target.value)}),
        h('details',null,h('summary',null,'本地连接参数（可选）'),
          h('label',null,'每行填写“字段名=值”，例如 endpoint 或 token。只提交给本机适配器。',
            h('textarea',{className:'ab-input',rows:3,autoComplete:'off',spellCheck:false,value:parameters,onChange:e=>setParameters(e.target.value)}))),
        h('div',{className:'ab-flex'},h('button',{className:'ab-btn',type:'submit',disabled:busy||!input.trim()},busy?'处理中…':'询问或预览'),h('button',{className:'ab-btn primary',type:'submit',value:'execute',disabled:busy||!input.trim()},'执行请求'))),
      error && h('p',{role:'alert',className:'ab-note err'},error)))
}
