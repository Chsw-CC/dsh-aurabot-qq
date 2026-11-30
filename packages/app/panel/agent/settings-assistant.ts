import { configRevision } from '../../../../src/core/config/index.ts'
import type { SettingsField } from '../../../../src/core/config/shape/schema.ts'

type Field = Pick<SettingsField, 'type' | 'min' | 'max' | 'options' | 'step'> & { path: string[]; label: string; current?: unknown }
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
const forbidden = new Set(['__proto__','constructor','prototype'])
const sensitive = /token|password|passwd|secret|credential|cookie|api.?key|private.?key|密钥|密码|令牌|凭据/i
export function settingsCatalog(cfg, modules): Field[] {
  const fields: Field[] = core.map(([key,label,min,max]) => {
    const path = key.split('.')
    return { path, label, type: min === undefined ? 'boolean' : 'number', min, max, current: cfg[path[0]]?.[path[1]] }
  })
  for (const mod of modules) {
    if (forbidden.has(mod.id)) continue
    fields.push({ path:['modules',mod.id,'enabled'], label:mod.name + ' · 插件总开关', type:'boolean', current:mod.enabled })
    if (mod.kind === 'adapter') continue
    for (const f of mod.settings || []) {
      if (!f.key || forbidden.has(f.key) || f.hidden || f.deprecated || sensitive.test(f.key+' '+f.label)) continue
      if (!['boolean','number','select','text','textarea'].includes(f.type)) continue
      const value = cfg.ext?.[mod.id]?.[f.key] ?? f.default
      const current = typeof value === 'boolean' || typeof value === 'number' || f.options?.some(o=>o.value===value) ? value : undefined
      fields.push({ path:['ext',mod.id,f.key], label:mod.name + ' · ' + (f.label || f.hint || f.key), type:f.type, min:f.min,max:f.max,step:f.step,options:f.options,current })
    }
  }
  return fields
}

export function validatedChanges(entries: unknown, catalog: Field[]) {
  if (!Array.isArray(entries) || entries.length > 20) throw Error('助手未返回有效的修改清单')
  return entries.map(change => {
    const f = Number.isInteger(change?.id) && catalog[change.id]
    const v = change?.value
    if (!f) throw Error('找不到助手指定的配置项')
    const valid = f.type === 'boolean' ? typeof v === 'boolean' : f.type === 'number'
      ? Number.isFinite(v) && (f.min == null || v >= f.min) && (f.max == null || v <= f.max)
      : f.type === 'select' ? f.options?.some(o => o.value === v) : typeof v === 'string' && v.length <= 2000
    if (!valid) throw Error('配置值无效：' + f.label)
    return { path:f.path, label:f.label, value:v }
  })
}

export function registerSettingsAssistant({http, getConfig, mods, generate}) {
  http.route('/model/settings-assistant', async req => {
    if (req.method !== 'POST') return {ok:false,message:'请使用 POST'}
    const {instruction, history} = await http.readBody(req)
    if (typeof instruction !== 'string' || !instruction.trim() || instruction.length > 2000) return {ok:false,message:'请输入 2000 字以内的问题'}
    // Keep explicitly labelled credentials out of prompts and conversation history.
    if (/(?:密码|口令|token|password|密钥|cookie|api.?key)\s*(?:是|为|[:=：])\s*\S|\bsk-[\w-]{8,}/i.test(instruction)) return {ok:false,message:'请只输入要接入的平台，凭据在本地连接表单填写。'}
    const revision = configRevision()
    const catalog = settingsCatalog(getConfig(),mods.status())
    const adapters = mods.adapterCatalog.list().map(({id,name,platforms})=>({id,name,platforms}))
    const recent = Array.isArray(history) ? history.filter(s=>typeof s==='string').slice(-4).map(s=>s.slice(0,500)) : []
    const answer = await generate({cfg:getConfig(), module:'settings-assistant', maxTokens:1400,
      system:'你是 AuraBot 设置助手。根据目录的真实当前值回答。只有明确请求修改时才返回 changes，当前没有匹配项就说明原因。接入机器人时从 adapters 选 adapterId 和 platform，凭据由本地表单接收。不得声称修改或连接已完成。只输出 JSON 对象 {answer, changes:[{id,value}], adapterId?,platform?}。',
      text:JSON.stringify({fields:catalog.map(({path,...f},id)=>({id,...f})), adapters, recent, instruction})})
    let result
    try { result=JSON.parse(String(answer).trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,'')) } catch { throw Error('模型未返回可读取的配置结果，请重试') }
    const changes = validatedChanges(result?.changes ?? [],catalog)
    const adapter = adapters.find(a=>a.id===result?.adapterId)
    if (result?.adapterId && !adapter) throw Error('实例中未安装此适配器')
    return {ok:true,revision,answer:String(result?.answer || ''),changes, ...(adapter && { connection:{id:adapter.id,platform:adapter.platforms.includes(result.platform)?result.platform:adapter.platforms[0]} })}
  })
}
