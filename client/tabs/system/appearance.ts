import { Card, h } from '../../core/ui/ui.ts'
import { useEffect, useRef, useState } from '../../core/ui/react.ts'
import { themes } from '../../../src/core/config/themes.ts'
import { schemeIds } from '../../../src/core/config/appearance-css.ts'
import { resolvedKey } from './theme-state.ts'
export { initialAppearance } from './theme-state.ts'
export function Appearance({ appearance, changeAppearance, systemDark }) {
  const [preview,setPreview]=useState(appearance)
  useEffect(()=>setPreview(appearance),[appearance])
  const key = resolvedKey(preview,systemDark)
  const fixed = appearance.scheme !== 'default'
  const select = (field,value,event) => {
    const next={...appearance,[field]:value}
    setPreview(next)
    changeAppearance(next,event)
  }
  const choices = (field,options,disabled=false) => h('div',{className:'ab-seg'},options.map(([id,label])=>h('button',{
    key:id,type:'button',disabled,'aria-pressed':appearance[field]===id,className:appearance[field]===id?'on':'',onClick:e=>select(field,id,e)
  },label)))
  return h('div',{className:'ab-grid'},
    h(Card,{title:'配色方案',desc:'“默认”跟随下方明暗模式；其他方案是整套配色，自带明暗。'},
      h('div',{className:'v2-themes'},schemeIds.map(id=>{
        const theme=themes[resolvedKey({...appearance,scheme:id},systemDark)]
        return h('button',{type:'button',key:id,'aria-pressed':appearance.scheme===id,onClick:e=>select('scheme',id,e)},
          h('span',{className:'v2-sample','data-scheme':resolvedKey({...appearance,scheme:id},systemDark)},h('i',null,theme.dots.split(' ').map((color,i)=>h('b',{key:i,style:{background:color}})))),
          h('span',null,theme.name),appearance.scheme===id && h('em',{'aria-hidden':true},'✓'))
      }))),
    h(Card,{title:'明暗模式',desc:fixed?'当前方案自带'+(themes[key].mode==='dark'?'暗色':'浅色'):undefined},
      choices('mode',[['system','跟随系统'],['light','浅色'],['dark','暗色']],fixed),
      !fixed && h('div',null,h('h4',null,'强调色'),choices('accent',[['ink','墨青'],['rose','樱粉'],['mono','黑白']]))),
    h(Card,{title:'实时预览'},h('section',{className:'v2-preview','data-scheme':key,'data-accent':preview.accent},
      h('b',null,'沙盒机器人'),h('span',null,'✓ 在线'),h('p',null,'接收消息',h('i',{className:'v2-preview-switch'})),h('blockquote',null,'收到，我在这里。'))))
}
export function QuickTheme({appearance,changeAppearance,go,recent}) {
  const el=useRef(null)
  return h('details',{className:'v2-quick',ref:el,onBlur:e=>{if(!e.currentTarget.contains(e.relatedTarget))el.current.open=false}},
    h('summary',{'aria-label':'主题'},'主题'),h('div',null,...recent.map(id=>h('button',{type:'button',key:id,onClick:e=>{el.current.open=false;changeAppearance({...appearance,scheme:id},e)}},themes[id==='default'?'default-light':id]?.name)),
      h('button',{type:'button',onClick:()=>{el.current.open=false;go('appearance')}},'更多…')))
}
