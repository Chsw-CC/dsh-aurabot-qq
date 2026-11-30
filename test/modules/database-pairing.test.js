import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createIdentityDirectory } from '../../src/core/store/identity.ts'
import { createOwnerPairing } from '../../src/core/bot/owner-pairing.ts'
import { openDatabase } from '../../packages/modules/database/store.ts'
import { normalize } from '../../src/core/config/index.ts'
import { cleanupDir } from '../helpers/cleanup.js'

test('绑定码限本机签发的账号、单次使用；管理员不能越级授权',t=>{
  t.mock.timers.enable({apis:['Date']})
  let cfg=normalize({})
  const pair=createOwnerPairing(()=>cfg,next=>{cfg=normalize(next)})
  const issue=()=>pair.issue('qq','bot','account').code
  const redeem=(id,code)=>pair.redeem('qq','bot','account',id,code)
  const first=issue()
  assert.equal(pair.redeem('qq','bot','other','boss',first),false)
  assert.equal(pair.redeem('tg','bot','account','boss',first),false)
  assert.equal(redeem('boss',first),true)
  assert.equal(redeem('other',first),false)
  const expired=issue()
  t.mock.timers.tick(300001)
  assert.equal(redeem('other',expired),false)
  assert.equal(redeem('admin',issue()),true)
  assert.deepEqual(cfg.owners.map(row=>row.role),[5,4])
  assert.deepEqual(cfg.inboundAccess.privateUsers.map(row=>row.id),['boss','admin'])
  const identities=createIdentityDirectory(()=>':memory:',()=>cfg)
  t.after(()=>identities.close())
  const scope={platform:'qq',botId:'bot'}
  const actor={type:'private',channelId:'admin',userId:'admin'}
  identities.authorize(scope,actor,'member',3)
  assert.equal(identities.level({...scope,kind:'user',id:'member'}),3)
  for(const level of [-1,1.5,4,5,6])assert.throws(()=>identities.authorize(scope,actor,'member',level))
  assert.throws(()=>identities.authorize(scope,actor,'boss',0))
})

test('数据库迁移、筛选、昵称编辑与跨平台关联互不转移权限',t=>{
  const root=mkdtempSync(join(tmpdir(),'aurabot-db-'))
  const path=join(root,'identity.sqlite')
  const cfg=normalize({owners:[{platform:'qq',botId:'q',userId:'same'}]})
  const directory=createIdentityDirectory(()=>path,()=>cfg)
  directory.initialize()
  let db=openDatabase(path,directory)
  t.after(()=>{db.close();directory.close();cleanupDir(root)})
  for(const [platform,botId] of [['qq','q'],['telegram','t']]){
    directory.observe({platform,botId},{type:'private',userId:'same',channelId:'same',userName:'花开富贵'})
  }
  const key={platform:'qq',botId:'q',kind:'user',id:'same'}
  db.set('user',key,{nickname:'小明的爸爸'})
  assert.equal(directory.nickname(key),'小明的爸爸')
  assert.equal(db.select('user',{},30,0,'小明')[0].name,'花开富贵')
  assert.throws(()=>db.set('user',{...key,platform:'telegram',botId:'t'},{auth:5}))
  db.changeGroup('create',0,'真实管理员','','')
  const group=db.groups()[0].id
  for(const p of ['qq','telegram'])db.changeGroup('link',group,'',p,'same')
  assert.deepEqual(db.linked('qq','same','telegram').map(r=>r.id),['same'])
  assert.equal(db.get('user',{platform:'telegram'})[0].auth,1)
  db.extend('events',{id:'integer',payload:'json'})
  db.create('events',{id:1,payload:{ok:true}})
  db.extend('events',{flag:'boolean'})
  db.set('events',{id:1},{flag:true})
  db.close();db=openDatabase(path,directory)
  assert.deepEqual(db.get('events',{id:1}),[{id:1,payload:{ok:true},flag:true}])
  assert.throws(()=>db.set('events',{},{flag:false}))
  assert.equal(db.remove('events',{id:1}),1)
  db.changeGroup('unlink',group,'','telegram','same')
  assert.equal(db.linked('qq','same','telegram').length,0)
})
