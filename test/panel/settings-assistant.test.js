import { test } from 'node:test'
import assert from 'node:assert/strict'
import { settingsCatalog, validatedChanges } from '../../packages/app/panel/agent/settings-assistant.ts'

test('助手仅使用声明字段，保留插件 ID 边界并隐藏凭据', () => {
  const mod = { id:'author/mod.v2', name:'测试插件', enabled:true, settings:[
    {key:'delay',label:'等待',type:'number',min:0,max:10},
    {key:'phrase',label:'提示',type:'text'},
    {key:'token',type:'password'},
    {key:'names',type:'array',item:{type:'text'}},
    {key:'accounts',type:'array',item:{type:'object',fields:[{key:'password',type:'password'}]}},
  ] }
  const fields = settingsCatalog({ext:{[mod.id]:{delay:3, phrase:'PRIVATE_TEXT', token:'PRIVATE_TOKEN'}}},[mod])
  assert.doesNotMatch(JSON.stringify(fields), /PRIVATE_|"token"/)
  const id = fields.findIndex(f=>f.path.at(-1)==='delay')
  assert.deepEqual(validatedChanges([{id,value:6}],fields)[0],{path:['ext',mod.id,'delay'],label:'测试插件 · 等待',value:6})
  assert.throws(()=>validatedChanges([{id,value:11}],fields))
  assert.throws(()=>validatedChanges([{id:9999,value:true}],fields))
  assert.ok(!fields.some(f=>f.path.at(-1)==='accounts'))
  const list = fields.findIndex(f=>f.path.at(-1)==='names')
  assert.deepEqual(validatedChanges([{id:list,value:['小明']}],fields)[0].value,['小明'])
  assert.throws(()=>validatedChanges([{id:list,value:[42]}],fields))
})
