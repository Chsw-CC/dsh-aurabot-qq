import { migrateBackend } from './migration.ts'
import { dataDir } from '../../../src/core/store/index.ts'
import type { IdentityDirectory } from '../../../src/core/store/identity.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { startDatabase, type DatabaseBackend } from './engine.ts'
import { openIdentityGroups } from './store.ts'
import { roomOf } from '../../../src/core/bot/room.ts'
import { isOwnerRoom } from '../../../src/core/config/owners.ts'

export const name = '数据库'
export const description = '查看、筛选和编辑平台身份与插件数据。'
export const inject = ['identity-directory', 'database-backend']
export const kind = 'service'

export async function apply(ctx:PluginContext) {
  const directory = ctx.require<IdentityDirectory>('identity-directory')
  directory.initialize()
  const database = openIdentityGroups(dataDir('identity.sqlite'))
  ctx.effect(()=>database.close())
  const {service, driver, close} = await startDatabase(ctx.require<DatabaseBackend>('database-backend'), dataDir('identity.sqlite'), directory)
  ctx.effect(close)
  ctx.provide('database', service)
  const panel = {access:'panel' as const}
  ctx.server.get('/database/tables', () => ({ ok:true,tables:Object.keys(service.tables),groups:database.groups() }),panel)
  function tableInfo(table: string) {
    const model = service.tables[table]
    if (!model) throw Error('数据表未注册')
    const primary = Array.isArray(model.primary) ? model.primary : [model.primary]
    const fields = Object.fromEntries(Object.entries(model.fields).map(([key, field]) => [key,field.deftype || field.type]))
    return {primary,fields}
  }
  ctx.server.get('/database/rows',async req=>{
    const q=new URL(req.url,'http://localhost').searchParams
    const table=q.get('table')||'user'
    const offset=Math.max(0,Math.trunc(Number(q.get('offset')))||0)
    const info=tableInfo(table)
    const ident=(value:string)=>'"'+value.replaceAll('"','""')+'"'
    const filter=q.get('q')||''
    const where=Object.keys(info.fields).map(k=>'instr(CAST('+ident(k)+' AS TEXT),?)>0').join(' OR ')
    const conditions: string[] = []
    const params: string[] = []
    if (filter) {
      conditions.push('('+where+')')
      params.push(...Object.keys(info.fields).map(()=>filter))
    }
    for (const field of Object.keys(info.fields)) {
      const value = q.get('field.'+field)
      if (!value) continue
      conditions.push('instr(CAST('+ident(field)+' AS TEXT),?)>0')
      params.push(value)
    }
    await service.prepared()
    const keys=driver.db.prepare('SELECT '+info.primary.map(ident).join(',')+' FROM '+ident(table)+
      (conditions.length?' WHERE '+conditions.join(' AND '):'')+' ORDER BY '+info.primary.map(ident).join(',')+' LIMIT 31 OFFSET ?')
      .all(...params, offset)
    const rows=keys.length?await service.get(table as never,{$or:keys.slice(0,30)} as never,{sort:Object.fromEntries(info.primary.map(k=>[k,'asc']))} as never):[]
    return {ok:true,...info, rows,more:keys.length>30}
  },panel)
  ctx.server.post('/database/edit',async req=>{
    const {table,key,patch}=await ctx.server.body(req)
    const info=tableInfo(table)
    if (!key || !patch || info.primary.some(k=>!Object.hasOwn(key,k)) ||
        Object.keys(patch).some(k=>info.primary.includes(k)||!Object.hasOwn(info.fields,k))) throw Error('请选择可编辑的字段')
    if (table === 'user' && Object.hasOwn(patch,'auth')) {
      if (Object.keys(patch).length !== 1 || ctx.harness.get?.('connection')?.admit(req)?.peer?.principal?.kind !== 'owner')
        throw Error('修改账号权限需要以部署者身份登录控制台')
      directory.grantFromConsole({platform:key.platform,botId:key.botId,kind:'user',id:key.id},patch.auth)
      return {ok:true}
    }
    await service.set(table as never,key,patch)
    return {ok:true}
  },panel)
  ctx.server.post('/database/groups',async req=>{
    const {action,groupId,name,platform,id}=await ctx.server.body(req)
    database.changeGroup(action,groupId,name,platform,id)
    return {ok:true}
  },panel)
  ctx.tool(({chat,actors})=>{
    const room=roomOf(chat.chatId)
    if(!room)return []
    function sender() {
      if(room.kind==='private')return room.id
      const ids=typeof actors==='function'?actors():[]
      return ids.length===1?String(ids[0]):''
    }
    const tools=[ctx.defineTool({name:'set_my_nickname',description:'在对方明确说出希望使用的称呼时，记录当前发言用户的昵称。',
      properties:{nickname:{type:'string',description:'对方指定的称呼'}},required:['nickname'],
      execute:({nickname})=>{
        const id=sender()
        return {ok:Boolean(id && directory.setNickname({platform:room.platform,botId:room.botId,kind:'user',id},nickname))}
      }})]
    if(isOwnerRoom(ctx.root.config,chat.chatId))tools.push(ctx.defineTool({name:'resolve_linked_account',
      description:'在主人私聊中查找主人自己已关联的其他平台账号。返回多个账号时先确认要使用哪个。',properties:{platform:{type:'string'}},required:['platform'],
      execute:({platform})=>{
        const accounts=isOwnerRoom(ctx.root.config,chat.chatId)?database.linked(room.platform,room.id,platform):[]
        return {ok:true,accounts,message:accounts.map(a=>a.platform+' · '+a.id).join('、') || '尚未关联此平台的账号'}
      }}))
    return tools
  })
  return { migrate(target: DatabaseBackend) {
    migrateBackend(driver.db, target)
    driver.db.exec('PRAGMA query_only=ON')
    return () => { if (driver.db.isOpen) driver.db.exec('PRAGMA query_only=OFF') }
  }, async testService() {
    await service.get('user' as never, {}, { limit:1 })
    return { ok:true, message:'身份表查询成功' }
  } }

}
