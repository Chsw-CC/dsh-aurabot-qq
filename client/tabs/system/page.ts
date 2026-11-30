import { pluginPageUrl } from '../../core/ui/page-url.ts'
import { h } from '../../core/ui/ui.ts'
import { useEffect,useRef,useMemo } from '../../core/ui/react.ts'
import { resolvedKey, type Appearance } from './theme-state.ts'
import { themes,tokens } from '../../../src/core/config/themes.ts'

export function PluginPageFrame({ page, appearance, systemDark, extraThemes = {} }: {page:{name:string;path:string;url:string};appearance:Appearance;systemDark:boolean;extraThemes?:Record<string,{mode:string}>}) {
  const frame=useRef(null as HTMLIFrameElement | null)
  const key=resolvedKey(appearance,systemDark,extraThemes)
  const mode=(extraThemes[key] || themes[key]).mode
  const params={scheme:appearance.scheme,mode,accent:appearance.accent}
  const url=useMemo(()=>{
    const value=pluginPageUrl(page.url)
    const src=new URL(value)
    if(page.path==='/sandbox') src.hash=new URLSearchParams(params).toString()
    else for(const [k,v] of Object.entries(params))src.searchParams.set(k,v)
    return src
  },[page.url,page.path])
  const send=()=>{
    const root=frame.current?.closest('.ab-root')
    if(!root || !['http:','https:'].includes(url.protocol))return
    const css=getComputedStyle(root)
    const colors=Object.fromEntries(tokens.split(' ').map(k=>[k,css.getPropertyValue('--'+k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())).trim()]))
    frame.current?.contentWindow?.postMessage({type:'aurabot:theme',...params,colors},url.origin)
  }
  useEffect(send,[key,appearance.accent,url])
  if(!['http:','https:'].includes(url.protocol)) return h('p',null,'无法打开此地址')
  if(/\.(json|txt|md|xml|csv)$/i.test(url.pathname))return h('a',{href:pluginPageUrl(page.url),target:'_blank',rel:'noreferrer'},'在新窗口打开')
  return h('iframe',{ref:frame,src:url.href,onLoad:send,title:page.name,className:'v2-frame '+(page.path==='/sandbox'?'ab-sandbox-frame':'')})
}
