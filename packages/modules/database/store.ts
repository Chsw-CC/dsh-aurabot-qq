import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { IdentityDirectory, SubjectKey } from '../../../src/core/store/identity.ts'

type RecordData = Record<string, any>
const types = { string:'TEXT', text:'TEXT', integer:'INTEGER', unsigned:'INTEGER', boolean:'INTEGER', double:'REAL', float:'REAL', json:'TEXT' }
type Fields = Record<string, keyof typeof types>
interface Model { primary: string[]; fields: Fields }
const system = { platform:'string', botId:'string', kind:'string', id:'string', name:'string', nickname:'string', auth:'integer', seen:'integer' } as const
const identifiers = ['platform','botId','kind','id']
function quote(name: string) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_.]{0,95}$/.test(name)) throw Error('无效的表名或列名')
  return '"' + name + '"'
}

export function openDatabase(path: string, directory: IdentityDirectory) {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS plugin_models(name TEXT PRIMARY KEY, model TEXT NOT NULL)')
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS identity_groups(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS linked_accounts(platform TEXT NOT NULL,id TEXT NOT NULL,
      groupId INTEGER NOT NULL REFERENCES identity_groups(id) ON DELETE CASCADE,PRIMARY KEY(platform,id));`)
  db.function('effective_auth', (platform,botId,kind,id) => directory.level({platform,botId,kind,id} as SubjectKey))
  for (const [table, source] of [['user','users'],['channel','channels']]) {
    db.exec('CREATE TEMP VIEW '+quote(table)+' AS SELECT platform,botId,kind,id,name,nickname,effective_auth(platform,botId,kind,id) AS auth,seen FROM '+source)
  }
  function model(table:string): Model {
    if (table === 'user' || table === 'channel') return { primary:identifiers, fields:system }
    const row = db.prepare('SELECT model FROM plugin_models WHERE name=?').get(table)
    if (!row) throw Error('未注册的数据表')
    return JSON.parse(String(row.model))
  }
  const storage = (table:string) => quote(table === 'user' || table === 'channel' ? table : 'plugin.'+table)
  function value(type:string,input:any): SQLInputValue {
    if (input === null) return null
    if (type === 'json') return JSON.stringify(input)
    if (type === 'boolean' && typeof input === 'boolean') return Number(input)
    if (['integer','unsigned','boolean'].includes(type) && Number.isSafeInteger(input) && (type !== 'unsigned' || input>=0) && (type!=='boolean'||input===0||input===1)) return input
    if (['double','float'].includes(type) && Number.isFinite(input)) return input
    if (['string','text'].includes(type) && typeof input === 'string') return input
    throw Error('字段值与类型不匹配')
  }
  function entries(m:Model,data:RecordData) {
    return Object.entries(data).map(([k,v])=>{
      if (!Object.hasOwn(m.fields,k)) throw Error('未知字段 '+k)
      return [quote(k),value(m.fields[k],v)] as const
    })
  }
  function where(pairs:ReturnType<typeof entries>) { return pairs.length ? ' WHERE '+pairs.map(([k])=>k+' IS ?').join(' AND ') : '' }
  function select(table:string,query:RecordData,limit:number,offset:number,filter='') {
    const m=model(table), pairs=entries(m,query), args=pairs.map(([,v])=>v)
    let clause=where(pairs)
    if (filter) {
      clause+=(pairs.length?' AND (':' WHERE (')+Object.keys(m.fields).map(k=>'instr(CAST('+quote(k)+' AS TEXT),?)>0').join(' OR ')+')'
      args.push(...Object.keys(m.fields).map(()=>filter))
    }
    return db.prepare('SELECT * FROM '+storage(table)+clause+' ORDER BY '+m.primary.map(quote).join(',')+' LIMIT ? OFFSET ?')
      .all(...args,limit,offset).map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,v==null?v:m.fields[k]==='json'?JSON.parse(String(v)):m.fields[k]==='boolean'?Boolean(v):v])))
  }
  function custom(table:string) { if (['user','channel'].includes(table)) throw Error('平台身份由收到的消息创建') }
  return {
    groups() {
      return db.prepare('SELECT id,name FROM identity_groups ORDER BY name').all().map(row=>({...row,
        accounts:db.prepare('SELECT platform,id FROM linked_accounts WHERE groupId=? ORDER BY platform,id').all(row.id)}))
    },
    changeGroup(action:string, groupId:number, name:string, platform:string, id:string) {
      if (action==='create' || action==='rename') {
        if(typeof name!=='string' || !name.trim() || name.length>128)throw Error('请输入 1 至 128 字的身份名称')
        if(action==='create')db.prepare('INSERT INTO identity_groups(name) VALUES(?)').run(name.trim())
        else db.prepare('UPDATE identity_groups SET name=? WHERE id=?').run(name.trim(),groupId)
      } else if(action==='link'){
        if(!db.prepare('SELECT 1 FROM users WHERE platform=? AND id=? LIMIT 1').get(platform,id))throw Error('请选择已登记的用户账号')
        db.prepare('INSERT INTO linked_accounts VALUES(?,?,?) ON CONFLICT(platform,id) DO UPDATE SET groupId=excluded.groupId').run(platform,id,groupId)
      } else if(action==='unlink') db.prepare('DELETE FROM linked_accounts WHERE platform=? AND id=? AND groupId=?').run(platform,id,groupId)
      else if(action==='delete')db.prepare('DELETE FROM identity_groups WHERE id=?').run(groupId)
      else throw Error('未知的身份分组操作')
    },
    linked(platform:string,id:string,destination:string) {
      return db.prepare('SELECT platform,id FROM linked_accounts WHERE groupId=(SELECT groupId FROM linked_accounts WHERE platform=? AND id=?) AND platform=? ORDER BY id').all(platform,id,destination)
    },
    close:()=>db.close(),
    tables:()=>['user','channel',...db.prepare('SELECT name FROM plugin_models ORDER BY name').all().map(r=>String(r.name))],
    model, select,
    extend(table:string,fields:Fields,options:{primary?:string|string[]}={}) {
      custom(table);quote(table)
      if (!Object.keys(fields).length) throw Error('请声明字段')
      for(const [key,type] of Object.entries(fields)) {quote(key); if(!Object.hasOwn(types,type))throw Error('未知字段类型')}
      db.exec('BEGIN IMMEDIATE')
      try {
        const existing=db.prepare('SELECT model FROM plugin_models WHERE name=?').get(table)
        const old:Model|undefined=existing && JSON.parse(String(existing.model))
        const requested=options.primary??old?.primary??'id'
        const primary=Array.isArray(requested)?requested:[requested]
        const all={...old?.fields,...fields}
        if(!primary.length || primary.some(k=>!Object.hasOwn(all,k)))throw Error('需要声明主键字段')
        if(old && JSON.stringify(primary)!==JSON.stringify(old.primary))throw Error('已有表的主键不可修改')
        const column=(k:string)=>quote(k)+' '+types[all[k]]+(primary.includes(k)?' NOT NULL':'')
        if (!old) db.exec('CREATE TABLE '+storage(table)+' ('+Object.keys(all).map(column).join(',')+', PRIMARY KEY ('+primary.map(quote).join(',')+'))')
        else for(const k of Object.keys(fields)){
          if (!Object.hasOwn(old.fields,k)) db.exec('ALTER TABLE '+storage(table)+' ADD COLUMN '+column(k))
          else if(old.fields[k]!==fields[k])throw Error('已有字段的类型不可修改')
        }
        db.prepare('INSERT OR REPLACE INTO plugin_models VALUES(?,?)').run(table,JSON.stringify({primary,fields:all}))
        db.exec('COMMIT')
      } catch(e){db.exec('ROLLBACK');throw e}
    },
    get:(table:string,query:RecordData={})=>select(table,query,-1,0),
    create(table:string,row:RecordData) {
      custom(table);const pairs=entries(model(table),row)
      db.prepare('INSERT INTO '+storage(table)+' ('+pairs.map(([k])=>k).join(',')+') VALUES ('+pairs.map(()=>'?').join(',')+')').run(...pairs.map(([,v])=>v))
      return row
    },
    set(table:string,query:RecordData,patch:RecordData) {
      const m=model(table), condition=entries(m,query), changes=entries(m,patch)
      if (!condition.length || !changes.length || Object.keys(patch).some(k=>m.primary.includes(k)))throw Error('请提供查询条件与可编辑的字段')
      if(table==='user'||table==='channel'){
        if(m.primary.some(k=>typeof query[k]!=='string')||Object.keys(patch).some(k=>k!=='nickname'&&k!=='auth')) throw Error('平台身份只允许编辑昵称和权限')
        const key=query as SubjectKey
        if ((key.kind==='user') !== (table==='user'))throw Error('对象类型不匹配')
        const row=select(table,query,1,0)[0]
        if (!row)throw Error('身份记录已不存在')
        if (Object.hasOwn(patch,'nickname') && (typeof patch.nickname!=='string'||patch.nickname.length>128))throw Error('昵称最长 128 字')
        if (Object.hasOwn(patch,'auth') && Object.hasOwn(patch,'nickname')) throw Error('请一次编辑一个身份字段')
        if (Object.hasOwn(patch,'auth')) directory.setLevel(key,patch.auth)
        else directory.setNickname(key,patch.nickname)
        return
      }
      db.prepare('UPDATE '+storage(table)+' SET '+changes.map(([k])=>k+'=?').join(',')+where(condition)).run(...changes.map(([,v])=>v),...condition.map(([,v])=>v))
    },
    remove(table:string,query:RecordData) {
      custom(table);const pairs=entries(model(table),query)
      if(!pairs.length)throw Error('删除需要查询条件')
      return db.prepare('DELETE FROM '+storage(table)+where(pairs)).run(...pairs.map(([,v])=>v)).changes
    },
  }
}
