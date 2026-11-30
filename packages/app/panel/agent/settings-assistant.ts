import { DEFAULTS } from '../../../../src/core/config/shape/defaults.ts'
import { configRevision } from '../../../../src/core/config/index.ts'
import type { SettingsField } from '../../../../src/core/config/shape/schema.ts'

type Field = Pick<SettingsField, 'type' | 'min' | 'max' | 'options' | 'step' | 'item' | 'fields'> & { path: string[]; label: string; current?: unknown }
const core: Array<[string, string, number?, number?]> = [
  ['merge.enabled','聊天 · 合并连发'], ['merge.checkCompleteness','聊天 · 判断用户是否说完'],
  ['merge.waitSec','聊天 · 私聊基础停顿（秒）',0.5,10], ['merge.maxSec','聊天 · 私聊最多等多久（秒）',2,30],
  ['merge.incompleteWaitSec','聊天 · 话没说完时等待（秒）',1,60], ['merge.groupWaitSec','聊天 · 群聊停顿（秒）',1,20],
  ['merge.groupMaxSec','聊天 · 群聊最长等待（秒）',3,60], ['chat.seedHistory','聊天 · 新会话补看聊天记录'],
  ['chat.turnTimeoutMinutes','聊天 · 一轮最多等多久（分钟）',0,180],
  ['stickers.autoChance','表情包 · 自动配表情概率（0 到 1）',0,1], ['stickers.faces','表情包 · 平台小黄脸'],
  ['stickers.collect','表情包 · 收藏表情'], ['voice.autoChance','语音 · 短回复转语音概率（0 到 1）',0,1],
  ['imageGen.fallbackEnabled','生图 · 失败后自动切换'], ['notice.enabled','全局 · 待办通知'],
  ['notice.windowSec','全局 · 通知合并等待（秒）',0,300],
]
const sections = {group:'聊天',chat:'聊天',merge:'聊天',stickers:'表情包',voice:'语音',video:'视频',song:'翻唱',imageGen:'生图',mood:'心情',memory:'记忆',notice:'待办通知',local:'自定义服务',browser:'浏览器',speakUp:'主动私聊'}
const forbidden = new Set(['__proto__','constructor','prototype'])
function editable(field) {
  if (!field || field.hidden || field.deprecated || sensitive.test((field.key || '') + ' ' + (field.label || ''))) return false
  if (field.key && forbidden.has(field.key)) return false
  if (field.type === 'array') return editable(field.item)
  if (field.type === 'object') return Boolean(field.fields?.length) && field.fields.every(editable)
  return ['boolean','number','select','text','textarea'].includes(field.type)
}

function descriptor(f) {
  const { type, min, max, step, options } = f
  return {type,min,max,step,options,
    ...(type === 'array' && {item:descriptor(f.item)}),
    ...(type === 'object' && {fields:f.fields.map(v=>({...descriptor(v),key:v.key,label:v.label,required:v.required}))})}
}
function validValue(f,v) {
  switch (f.type) {
    case 'number': return Number.isFinite(v) && (f.min == null || v >= f.min) && (f.max == null || v <= f.max)
    case 'boolean': return typeof v === 'boolean'
    case 'select': return f.options?.some(o=>o.value===v)
    case 'array': return Array.isArray(v) && v.length<=200 && v.every(item=>validValue(f.item,item))
    case 'object': return v && typeof v === 'object' && !Array.isArray(v) &&
      Object.keys(v).every(key=>f.fields.some(c=>c.key===key)) &&
      f.fields.every(c=>Object.hasOwn(v,c.key) ? validValue(c,v[c.key]) : !c.required)
    default: return typeof v === 'string' && v.length<=2000
  }
}

const credentialInput = /(?:密码|口令|token|password|密钥|cookie|api.?key)\s*(?:是|为|[:=：])\s*\S|\bsk-[\w-]{8,}/i
const sensitive = /token|password|passwd|secret|credential|cookie|api.?key|private.?key|密钥|密码|令牌|凭据/i
export function settingsCatalog(cfg, modules): Field[] {
  const fields: Field[] = core.map(([key,label,min,max]) => {
    const path = key.split('.')
    return { path, label, type: min === undefined ? 'boolean' : 'number', min, max, current: cfg[path[0]]?.[path[1]] }
  })
  // Only walk the shipped defaults: user IDs, per-chat records and ad-hoc keys
  // in live configuration never enter the catalog.
  const described = new Set(fields.map(f=>f.path.join('.')))
  function addDefaults(shape, current, path: string[], section: string) {
    for (const [key,value] of Object.entries(shape)) {
      const keys = [...path,key]
      if (sensitive.test(key) || described.has(keys.join('.'))) continue
      if (value && typeof value === 'object' && !Array.isArray(value)) addDefaults(value,current?.[key],keys,section)
      if (typeof value !== 'boolean' && typeof value !== 'number') continue
      fields.push({ path:keys, label:section+' · '+keys.slice(1).join('.'), type:typeof value === 'number'?'number':'boolean', current:current?.[key] ?? value })
    }
  }
  for (const [key,label] of Object.entries(sections)) addDefaults(DEFAULTS[key],cfg[key],[key],label)
  for (const mod of modules) {
    if (forbidden.has(mod.id)) continue
    fields.push({ path:['modules',mod.id,'enabled'], label:mod.name + ' · 插件总开关', type:'boolean', current:mod.enabled })
    if (mod.kind === 'adapter') continue
    for (const f of mod.settings || []) {
      if (!f.key || !editable(f)) continue
      const value = cfg.ext?.[mod.id]?.[f.key] ?? f.default
      const current = typeof value === 'boolean' || typeof value === 'number' || f.options?.some(o=>o.value===value) ? value : undefined
      fields.push({ path:['ext',mod.id,f.key], label:mod.name + ' · ' + (f.label || f.hint || f.key), ...descriptor(f),current })
    }
  }
  return fields
}

export function validatedChanges(entries: unknown, catalog: Field[]) {
  if (!Array.isArray(entries) || entries.length > 20) throw Error('助手未返回有效的修改清单')
  return entries.map(change => {
    const f = Number.isInteger(change?.id) ? catalog[change.id] : undefined
    const v = change?.value
    if (!f) throw Error('找不到助手指定的配置项')
    if (!validValue(f,v)) throw Error('配置值无效：' + f.label)
    return { path:f.path, label:f.label, value:v }
  })
}

export function registerSettingsAssistant({http, getConfig, mods, generate}) {
  http.route('/model/settings-assistant', async req => {
    if (req.method !== 'POST') return {ok:false,message:'请使用 POST'}
    const {instruction, history} = await http.readBody(req)
    if (typeof instruction !== 'string' || !instruction.trim() || instruction.length > 2000) return {ok:false,message:'请输入 2000 字以内的问题'}
    // Keep explicitly labelled credentials out of prompts and conversation history.
    if (credentialInput.test(instruction)) return {ok:false,message:'请只输入要接入的平台，凭据在本地连接表单填写。'}
    const revision = configRevision()
    const catalog = settingsCatalog(getConfig(),mods.status())
    const adapters = mods.adapterCatalog.list().map(({id,name,platforms})=>({id,name,platforms}))
    const recent = Array.isArray(history) ? history.filter(s=>typeof s==='string' && !credentialInput.test(s)).slice(-4).map(s=>s.slice(0,500)) : []
    const answer = await generate({cfg:getConfig(), module:'settings-assistant', maxTokens:1400,
      system:'你是 AuraBot 设置助手。根据目录的真实当前值回答。目录里的内部 ID 不在回复中展示。未提供 current 的字段当前值不可读，不要猜测，不要用整表覆盖去实现要求保留原内容的局部修改。目录中没有的能力请说当前助手不能配置，不要断言插件本身没有。只有明确请求修改时才返回 changes，当前没有匹配项就说明原因。接入机器人时从 adapters 选 adapterId 和 platform，凭据由本地表单接收。不得声称修改或连接已完成。只输出 JSON 对象 {answer, changes:[{id,value}], adapterId?,platform?}。',
      text:JSON.stringify({fields:catalog.map(({path,...f},id)=>({id,...f})), adapters, recent, instruction})})
    let result
    try { result=JSON.parse(String(answer).trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,'')) } catch { throw Error('模型未返回可读取的配置结果，请重试') }
    const changes = validatedChanges(result?.changes ?? [],catalog)
    const adapter = adapters.find(a=>a.id===result?.adapterId)
    if (result?.adapterId && !adapter) throw Error('实例中未安装此适配器')
    return {ok:true,revision,answer:String(result?.answer || ''),changes, ...(adapter && { connection:{id:adapter.id,platform:adapter.platforms.includes(result.platform)?result.platform:adapter.platforms[0]} })}
  })
}
