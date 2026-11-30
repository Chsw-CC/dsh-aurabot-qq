export type Order = { groups:string[]; items:Record<string,string[]>; workbench:string[] }
export const emptyOrder = (): Order => ({groups:[],items:{},workbench:[]})
export function mergedOrder(defaults:string[],saved:string[] = []) {
  return [...new Set([...saved.filter(id=>defaults.includes(id)),...defaults])]
}
export function ordered(state:Order,scope:string,defaults:string[]) {
  return mergedOrder(defaults,scope==='workbench'?state.workbench:scope==='groups'?state.groups:state.items[scope] || [])
}
export function moveEntry(state:Order,scope:string,id:string,toScope:string,target:string,defaults:string[]):Order {
  if(scope!==toScope || !defaults.includes(target) || !defaults.includes(id) || id===target)return state
  const ids=ordered(state,scope,defaults)
  const destination=ids.indexOf(target)
  ids.splice(ids.indexOf(id),1)
  ids.splice(destination,0,id)
  return scope==='groups'?{...state,groups:ids}:scope==='workbench'?{...state,workbench:ids}:{...state,items:{...state.items,[scope]:ids}}
}
export function resetOrder(state:Order,scope?:string):Order {
  if(!scope)return emptyOrder()
  if(scope==='groups'||scope==='workbench')return {...state,[scope]:[]}
  const items={...state.items};delete items[scope];return {...state,items}
}
export function readOrder():Order {
  try{
    const data=JSON.parse(localStorage.getItem('aurabot.navOrder')||'{}')
    const strings=value=>Array.isArray(value)?value.filter(id=>typeof id==='string'):[]
    return {groups:strings(data.groups),workbench:strings(data.workbench).includes('global') ? strings(data.workbench) : [],items:Object.fromEntries(Object.entries(data.items||{}).map(([k,v])=>[k,strings(v)]))}
  }catch{return emptyOrder()}
}
export const collapsedFor = (wide:boolean,narrow:boolean,manual:boolean|null)=>!narrow && (manual??wide)
