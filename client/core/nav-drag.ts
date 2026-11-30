import React,{useRef,useState,useEffect} from './ui/react.ts'
import { moveEntry, readOrder, resetOrder, ordered } from './nav-order.ts'
const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches
const position=(scope,id)=>JSON.stringify([scope,id])

export function useNavOrdering(root,defaults) {
  const [order,setOrder]=useState(readOrder)
  const [drag,setDrag]=useState(null)
  const [announcement,announce]=useState('')
  const pending=useRef(null), gesture=useRef(null), blockClick=useRef(false), positions=useRef(null)
  const bounds=()=>new Map(Array.from(root.current?.querySelectorAll('[data-order-key]')||[],(e:HTMLElement)=>[e.dataset.orderKey,e.getBoundingClientRect().top]))
  const animateNext=()=>{positions.current=bounds()}
  React.useLayoutEffect(()=>{
    const old=positions.current;positions.current=null
    if(!old || reduced())return
    for(const e of root.current?.querySelectorAll('[data-order-key]')||[]){
      const dy=old.get(e.dataset.orderKey)-e.getBoundingClientRect().top
      if(dy)e.animate([{transform:'translateY('+dy+'px)'},{transform:'none'}],{duration:180,easing:'ease-out'})
    }
  },[order,drag])
  const commit=next=>{animateNext();setOrder(next);try{localStorage.setItem('aurabot.navOrder',JSON.stringify(next))}catch{}}
  const reset=(scope?:string)=>{commit(resetOrder(order,scope));announce('已恢复默认顺序')}
  const cancelTimer=()=>{if(pending.current)clearTimeout(pending.current.timer);pending.current=null}
  useEffect(()=>{
    const move=e=>{
      const wait=pending.current
      if(wait && Math.hypot(e.clientX-wait.x,e.clientY-wait.y)>4)cancelTimer()
      const g=gesture.current;if(!g)return
      e.preventDefault()
      const hovered=document.elementFromPoint(e.clientX,e.clientY)
      const row=(g.scope==='groups'?hovered?.closest('[data-order-scope="groups"]'):hovered?.closest('[data-order-key]')) as HTMLElement
      const valid=row?.dataset.orderScope===g.scope
      const over=valid?row.dataset.orderId:null
      if(g.over!==over || g.valid!==valid){animateNext();Object.assign(g,{over,valid});setDrag({...g})}
      if(g.ghost){g.ghost.style.left=e.clientX+10+'px';g.ghost.style.top=e.clientY+8+'px'}
    }
    const end=e=>{
      cancelTimer()
      const g=gesture.current;if(!g)return
      gesture.current=null;g.ghost?.remove();animateNext();setDrag(null)
      if(e.type!=='pointercancel' && g.valid && g.over && g.over!==g.id){
        const next=moveEntry(g.base,g.scope,g.id,g.scope,g.over,g.ids);commit(next);announce('已移到第 '+(ordered(next,g.scope,g.ids).indexOf(g.id)+1)+' 位')
      }else if(!reduced())g.el.animate([{transform:'scale(1.025)'},{transform:'scale(1)'}],{duration:200})
    }
    document.addEventListener('pointermove',move,{passive:false});document.addEventListener('pointerup',end);document.addEventListener('pointercancel',end)
    return ()=>{cancelTimer();gesture.current?.ghost?.remove();document.removeEventListener('pointermove',move);document.removeEventListener('pointerup',end);document.removeEventListener('pointercancel',end)}
  },[])
  const bindings=(scope,id)=>({
    'data-order-key':position(scope,id),'data-order-id':id,'data-order-scope':scope,
    onPointerDown:e=>{
      if(e.target.closest('[data-nosort]')){blockClick.current=false;return}
      if(e.button!==0 || !e.isPrimary)return
      e.stopPropagation();blockClick.current=false;cancelTimer()
      const el=e.currentTarget,x=e.clientX,y=e.clientY,touch=e.pointerType==='touch'
      const start=()=>{
        cancelTimer();blockClick.current=true;if(touch)navigator.vibrate?.(10)
        const ghost=document.createElement('div');ghost.className='v2-drag-ghost';ghost.textContent=el.querySelector('button')?.textContent || el.textContent
        ghost.style.cssText='width:'+el.clientWidth+'px;left:'+(x+10)+'px;top:'+(y+8)+'px'
        root.current.append(ghost)
        gesture.current={scope,id,over:id,valid:true,ghost,el,ids:defaults[scope],base:order}
        setDrag({...gesture.current})
      }
      if(e.target.closest('.v2-grip')){e.preventDefault();start()}else pending.current={x,y,timer:setTimeout(start,touch?400:250)}
    },
    onClickCapture:e=>{if(blockClick.current){blockClick.current=false;e.preventDefault();e.stopPropagation()}},
    onKeyDown:e=>{
      if(!e.altKey || !['ArrowUp','ArrowDown'].includes(e.key))return
      e.preventDefault();e.stopPropagation()
      const ids=ordered(order,scope,defaults[scope]),i=ids.indexOf(id)+(e.key==='ArrowUp'?-1:1)
      if(ids[i]){commit(moveEntry(order,scope,id,scope,ids[i],ids));announce('已移到第 '+(i+1)+' 位')}
    },
    'data-lifted':drag?.scope===scope && drag.id===id || undefined,
    'data-insert':drag?.scope===scope && drag.over===id && drag.id!==id || undefined,
  })
  const displayed=drag?.over && drag.valid ?moveEntry(order,drag.scope,drag.id,drag.scope,drag.over,drag.ids):order
  return {order:displayed,drag,bindings,reset,announcement}
}
