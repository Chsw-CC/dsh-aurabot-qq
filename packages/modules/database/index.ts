import { dataDir } from '../../../src/core/store/index.ts'
import type { IdentityDirectory } from '../../../src/core/store/identity.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { openDatabase } from './store.ts'
import { roomOf } from '../../../src/core/bot/room.ts'
import { isOwnerRoom } from '../../../src/core/config/owners.ts'

export const name = '数据库'
export const description = '查看、筛选和编辑平台身份与插件数据。'
export const inject = ['identity-directory']
export const kind = 'service'

export function apply(ctx:PluginContext) {
  const directory = ctx.require<IdentityDirectory>('identity-directory')
  directory.initialize()
  const database = openDatabase(dataDir('identity.sqlite'), directory)
  ctx.effect(()=>database.close())
  const {extend,get,create,set,remove}=database
  ctx.provide('database',{extend,get,create,set,remove})
  const panel = {access:'panel' as const}
  ctx.server.get('/database/tables', () => ({ ok:true,tables:database.tables(),groups:database.groups() }),panel)
  ctx.server.get('/database/rows',req=>{
    const q=new URL(req.url,'http://localhost').searchParams
    const table=q.get('table')||'user'
    const offset=Math.max(0,Math.trunc(Number(q.get('offset')))||0)
    const rows=database.select(table,{},31,offset,q.get('q')||'')
    return {ok:true,...database.model(table), rows:rows.slice(0,30),more:rows.length>30}
  },panel)
  ctx.server.post('/database/edit',async req=>{
    const {table,key,patch}=await ctx.server.body(req)
    if(database.model(table).primary.some(k=>!Object.hasOwn(key,k)))throw Error('请选择完整主键')
    database.set(table,key,patch)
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
}
