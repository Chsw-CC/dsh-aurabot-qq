import { useEffect, useState } from '../../core/ui/react.ts'
import { get, post } from '../../core/api/api.ts'
import { Btn, Card, Select, h } from '../../core/ui/ui.ts'

const api='/database/'
const fieldNames={platform:'平台',botId:'机器人',id:'ID',kind:'类型',name:'平台名称',auth:'权限',nickname:'昵称',seen:'最近活动'}
const rank=['黑名单','普通成员','二级成员','控制台成员','管理员','拥有者']
const asText=value=>value == null?'':typeof value==='object'?JSON.stringify(value):String(value)

export function DatabasePage({toast}) {
  const [table,setTable]=useState('user'),[filter,setFilter]=useState(''),[page,setPage]=useState(0)
  const [tables,setTables]=useState([]),[groups,setGroups]=useState([]),[data,setData]=useState(null)
  const [columns,setColumns]=useState({})
  const [catalogError,setCatalogError]=useState('')
  const [loading,setLoading]=useState(true)
  const [query,setQuery]=useState('')
  const [revision,refresh]=useState(0),[edit,setEdit]=useState(null),[error,setError]=useState('')
  const [group,setGroup]=useState(''),[label,setLabel]=useState(''),[busy,setBusy]=useState(false)
  useEffect(()=>{
    const timer=setTimeout(()=>setQuery(new URLSearchParams([['q',filter.trim()],...Object.entries(columns).map(([key,value])=>['field.'+key,String(value)])]).toString()),150)
    return ()=>clearTimeout(timer)
  },[filter,columns])
  const selected=groups.find(g=>String(g.id)===group)
  useEffect(()=>{
    let active=true
    setCatalogError('');setTables([])
    get(api+'tables').then(r=>{if(!active)return;if(!r.ok)return setCatalogError(r.message);setTables(r.tables);setGroups(r.groups)})
    return ()=>{active=false}
  },[revision])
  useEffect(()=>{
    let active=true
    setEdit(null);setError('');setLoading(true)
    const q=new URLSearchParams(query);q.set('table',table);q.set('offset',String(page*30))
    get(api+'rows?'+q).then(r=>{if(!active)return;setLoading(false);if(!r.ok){setData(null);setError(r.message)}else setData({...r,table})})
    return ()=>{active=false}
  },[table,page,query,revision])
  async function write(route,payload) {
    if(busy)return
    setBusy(true)
    try {
      const result=await post(api+route,payload)
      if(!result.ok)throw Error(result.message)
      setEdit(null);refresh(n=>n+1)
      return true
    } catch(e){toast(e.message,'err');return false}
    finally {setBusy(false)}
  }
  function cell(row,key,column){
    const type=data.fields[column], value=row[column]
    const identity = table === 'user' || table === 'channel'
    const authority = identity && column === 'auth'
    const editable = !data.primary.includes(column) && !(identity && ['name','seen'].includes(column))
    const editing=edit?.key===key && edit?.column===column
    const display=authority ? value+' · '+rank[value] : identity && column==='seen'&&value ? new Date(value).toLocaleString() : asText(value)||'—'
    if(!editing)return editable?h('button',{className:'ab-btn ghost',title:'编辑'+(fieldNames[column]||column),onClick:()=>setEdit({key,column,value:asText(value)})},display):display
    const change=e=>setEdit({...edit,value:e.target.value})
    async function save(){
      try {
        const next=type==='json'||type==='boolean'?JSON.parse(edit.value):['integer','unsigned','double','float'].includes(type)?Number(edit.value):edit.value
        await write('edit',{table,key:JSON.parse(key),patch:{[column]:next}})
      } catch(e){toast('字段值格式不正确','err')}
    }
    return h('form',{className:'ab-db-editor',onSubmit:e=>{e.preventDefault();void save()}},
      authority?h(Select,{ariaLabel:'权限等级',value:edit.value,onChange:value=>setEdit({...edit,value}),
        options:rank.slice(0,table === 'user' ? (row.botId ? 6 : 1) : 6).map((r,i)=>({value:String(i),label:i+' · '+r}))}):
      h('input',{className:'ab-input',value:edit.value,autoFocus:true,onChange:change,'aria-label':fieldNames[column]||column}),
      h('button',{type:'submit',className:'ab-btn primary small',disabled:busy},'保存'),h('button',{type:'button',className:'ab-btn small',onClick:()=>setEdit(null)},'取消'))
  }
  const choose=t=>{setTable(t);setPage(0);setFilter('');setColumns({});setQuery('')}
  return h('div',{className:'ab-grid ab-database'},
    h('p',{role:'status',className:'ab-note '+(error||catalogError?'warn':loading||!tables.length?'':'ab-service-ready')},
      error||catalogError?'插件已启用，但服务未就绪。'+(catalogError||error):loading||!tables.length?'插件已启用，正在读取数据表…':'插件已启用，服务已经就绪。',
      (error||catalogError)&&h(Btn,{small:true,onClick:()=>refresh(n=>n+1)},'重试')),
    h('div',{className:'ab-db-workspace'},
      h('nav',{className:'ab-db-nav','aria-label':'数据表'},h('b',null,'数据表'),tables.map(t=>
        h('button',{type:'button',key:t,'aria-current':table===t?'page':undefined,onClick:()=>choose(t)},t))),
    h(Card,{title:table},
      h('div',{className:'ab-db-toolbar'},
        h('input',{className:'ab-input',type:'search','aria-label':'筛选记录',placeholder:'筛选当前表',value:filter,onChange:e=>{setFilter(e.target.value);setPage(0)}})),

      data?.table===table && h('div',{className:'ab-db-table',role:'region','aria-label':'记录',tabIndex:0},h('table',{className:'ab-table'},h('thead',null,h('tr',null,Object.keys(data.fields).map(k=>h('th',{key:k},fieldNames[k]||k,
        h('input',{className:'ab-input',type:'search','aria-label':'筛选 '+(fieldNames[k]||k),value:columns[k]||'',
          onChange:e=>{setColumns({...columns,[k]:e.target.value});setPage(0)}}))),table==='user'&&selected&&h('th',null,'身份关联'))),
        h('tbody',null,data.rows.map(row=>{
          const key=JSON.stringify(Object.fromEntries(data.primary.map(k=>[k,row[k]])))
          return h('tr',{key},Object.keys(data.fields).map(k=>h('td',{key:k},cell(row,key,k))),table==='user'&&selected&&h('td',null,h(Btn,{small:true,disabled:busy,onClick:()=>write('groups',{action:'link',groupId:selected.id,platform:row.platform,id:row.id})},'关联到 '+selected.name)))
        })))),
      data?.table===table && !data.rows.length && h('p',{className:'ab-muted'},'没有匹配的记录'),
      h('div',{className:'ab-db-pager'},h(Btn,{small:true,disabled:!page,onClick:()=>setPage(page-1)},'上一页'),h('span',null,'第 '+(page+1)+' 页'),h(Btn,{small:true,disabled:!data?.more,onClick:()=>setPage(page+1)},'下一页')))),
    table==='user'&&h(Card,{title:'跨平台身份关联',desc:'选择身份分组，再在上表关联对应的账号。每个账号保留自己的权限。'},
      h('div',{className:'ab-db-toolbar'},
        h(Select,{ariaLabel:'身份分组',value:group,onChange:id=>{setGroup(id);setLabel('')},
          options:[{value:'',label:'选择身份分组'},...groups.map(g=>({value:String(g.id),label:g.name}))]}),
        h('input',{className:'ab-input','aria-label':'分组名称',placeholder:'分组名称',value:label,onChange:e=>setLabel(e.target.value)}),
        h(Btn,{small:true,disabled:busy||!label.trim(),onClick:async()=>{if(await write('groups',{action:'create',name:label}))setLabel('')}},'新建'),
        selected&&h(Btn,{small:true,disabled:busy||!label.trim(),onClick:()=>write('groups',{action:'rename',groupId:selected.id,name:label})},'重命名')),
      selected?.accounts.map(a=>h('div',{key:JSON.stringify(a),className:'ab-flex'},h('span',null,a.platform+' · '+a.id),h(Btn,{small:true,disabled:busy,onClick:()=>write('groups',{action:'unlink',groupId:selected.id,...a})},'解除关联')))))
}
