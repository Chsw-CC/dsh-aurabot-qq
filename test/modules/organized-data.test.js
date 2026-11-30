import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { cleanupDir } from '../helpers/cleanup.js'
import { prepareStorage } from '../../src/core/store/layout.ts'
import { readSettings, writeSettings } from '../../src/core/config/state/files.ts'
import { createBackup, stageRestore, applyPendingRestore } from '../../packages/app/backup/backup.ts'
import { historyBeforeTurn } from '../../packages/modules/chat/history.ts'

test('七条连发只进入当前轮；此前同文的独立消息仍可补看', () => {
  const texts = ['我发现','了','一个事情','iwara','好像','是','一个网站啊']
  const current = texts.map((content,i) => ({id:String(i),createdAt:i+1,content}))
  const old = {id:'older',createdAt:0,content:texts[0]}
  const ids = new Set(current.map(m => m.id))
  assert.deepEqual(historyBeforeTurn(current, ids), [])
  assert.deepEqual(historyBeforeTurn([...current].reverse().concat(old), ids), [old])
})

test('旧目录迁移、独立插件写入、并发编辑和备份恢复', async t => {
  const root = mkdtempSync(join(tmpdir(),'aurabot-layout-'))
  const previousDir = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = root
  t.after(() => {
    if (previousDir) process.env.AURABOT_DATA_DIR = previousDir
    else delete process.env.AURABOT_DATA_DIR
    cleanupDir(root)
  })
  mkdirSync(join(root,'persona-data','alice'),{recursive:true})
  writeFileSync(join(root,'persona-data/alice/sessions.json'),'{"old":"session"}')
  mkdirSync(join(root,'chatlog'))
  writeFileSync(join(root,'chatlog/sample.jsonl'),'line')
  writeFileSync(join(root,'config.json'),JSON.stringify({enabled:true,ext:{foo:{a:1},bar:{b:2}}, modules:{}}))
  prepareStorage()
  prepareStorage()
  assert.deepEqual(readdirSync(root).sort(),['config','data','logs','mappings'])
  assert.equal(readFileSync(join(root,'logs/chat/sample.jsonl'),'utf8'),'line')
  const initial = readSettings()
  const barFile = join(root,'config/plugin-bar.json')
  const barTime = statSync(barFile,{bigint:true}).mtimeNs
  const foo = structuredClone(initial)
  foo.ext.foo.a = 3
  writeSettings(foo, initial)
  assert.equal(statSync(barFile,{bigint:true}).mtimeNs,barTime)
  const bar = structuredClone(initial)
  bar.ext.bar.b = 4
  writeSettings(bar,initial)
  assert.equal(readSettings().ext.foo.a,3)
  const conflict = structuredClone(initial)
  conflict.ext.foo.a = 5
  assert.throws(() => writeSettings(conflict,initial),/刷新/)
  const removed = structuredClone(readSettings())
  delete removed.ext.foo
  writeSettings(removed, readSettings())
  assert.throws(() => writeSettings(conflict,initial), /刷新/)
  const b = await createBackup({version:'2.0'})
  assert.deepEqual(b.skipped,[])
  assert.equal((await stageRestore(b.file)).ok,true)
  assert.ok(applyPendingRestore(42)>0)
  assert.equal(readSettings().ext.bar.b,4)
  assert.ok(existsSync(join(root,'mappings/personas/alice/sessions.json')))
})
