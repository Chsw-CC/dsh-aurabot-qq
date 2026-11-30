import { DatabaseSync } from 'node:sqlite'
import type { TargetType } from '../../types/core/target.ts'
import { listMembership, type InboundAccess } from '../../chat/inbound/filter/global-access.ts'
import { accountOwners, isOwnerOf, type Owner } from '../config/owners.ts'

export type SubjectKind = 'user' | TargetType
export interface SubjectKey { platform: string; botId: string; kind: SubjectKind; id: string }
interface IdentityRow extends SubjectKey { name: string; alias: string; level: number | null; seen: number }
type Scope = Pick<SubjectKey, 'platform' | 'botId'>
type Incoming = { type: TargetType; channelId: string; userId: string; userName?: string; channelName?: string }
type OwnerConfig = { owners?: Owner[]; inboundAccess?: InboundAccess }

function createDirectory(file: string) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL')
  function table(name: 'users' | 'channels') {
    db.exec(`CREATE TABLE IF NOT EXISTS ${name} (
      platform TEXT NOT NULL, botId TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '', alias TEXT NOT NULL DEFAULT '', level INTEGER CHECK(level BETWEEN 0 AND 5),
      seen INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (platform,botId,kind,id)) WITHOUT ROWID`)
    if (!db.prepare('PRAGMA table_info('+name+')').all().some(col => col.name === 'nickname')) {
      db.exec('ALTER TABLE '+name+" ADD COLUMN nickname TEXT NOT NULL DEFAULT ''")
    }
    return {
      observe: db.prepare(`INSERT INTO ${name} (platform,botId,kind,id,name,seen) VALUES (?,?,?,?,?,?)
        ON CONFLICT (platform,botId,kind,id) DO UPDATE SET seen=excluded.seen,
        name=CASE WHEN excluded.name<>'' THEN excluded.name ELSE ${name}.name END`),
      levels: db.prepare(`SELECT botId,level FROM ${name} WHERE platform=? AND botId IN (?, '') AND kind=? AND id=? AND level IS NOT NULL`),
      edit: db.prepare(`INSERT INTO ${name} (platform,botId,kind,id,alias,level) VALUES (?,?,?,?,?,?)
        ON CONFLICT (platform,botId,kind,id) DO UPDATE SET alias=excluded.alias,level=excluded.level`),
      grant: db.prepare(`INSERT INTO ${name} (platform,botId,kind,id,level) VALUES (?,?,?,?,?)
        ON CONFLICT (platform,botId,kind,id) DO UPDATE SET level=excluded.level`),
      remove: db.prepare(`DELETE FROM ${name} WHERE platform=? AND botId=? AND kind=? AND id=?`),
      list: db.prepare(`SELECT * FROM ${name} WHERE (?='' OR platform=?) AND (?='' OR botId=?) AND
        (?='' OR instr(id,?) OR instr(name,?) OR instr(alias,?))
        ORDER BY platform,botId,kind,id LIMIT ? OFFSET ?`),
    }
  }
  try {
    const users = table('users'), channels = table('channels')
    // Numeric grants written before owner pairing were never effective above 3.
    if (Number(db.prepare('PRAGMA user_version').get()?.user_version) === 0) {
      db.exec('BEGIN IMMEDIATE; UPDATE users SET level=3 WHERE level>3; PRAGMA user_version=1; COMMIT')
    }
    return { db, users, channels }
  } catch (error) { db.close(); throw error }
}

export function createIdentityDirectory(location: () => string, config: () => OwnerConfig, updateOwners?: (owners: Owner[]) => void) {
  let state: ReturnType<typeof createDirectory> | undefined
  let closed = false
  function store() {
    if (closed) throw new Error('身份目录已关闭')
    return state ??= createDirectory(location())
  }
  function owner(key: SubjectKey) {
    return key.kind === 'user' && isOwnerOf(config(), key.id, key.platform, key.botId)
  }
  function level(key: SubjectKey): number {
    const membership = listMembership(config().inboundAccess,{platform:key.platform,id:key.botId},
      {type:key.kind==='user'?'private':key.kind,userId:key.kind==='user'?key.id:'',channelId:key.id})
    if (membership === 'blacklisted') return 0
    if (owner(key)) {
      const binding = accountOwners(config(), key.platform, key.botId).find(row => row.userId === key.id)
      return binding?.role ?? 5
    }
    const table = key.kind === 'user' ? store().users : store().channels
    const rows = table.levels.all(key.platform, key.botId, key.kind, key.id)
    if (rows.some(row => row.level === 0)) return 0
    const grant = Number(rows.find(row => row.botId === key.botId)?.level ?? rows[0]?.level ?? 1)
    return grant
  }
  function authority(scope: Scope, message: Incoming) {
    if (listMembership(config().inboundAccess,{platform:scope.platform,id:scope.botId},message) === 'blacklisted') return 0
    const user = level({ ...scope, kind: 'user', id: message.userId })
    const required = level({ ...scope, kind: message.type, id: message.channelId })
    return required > 0 && user >= required ? user : 0
  }
  function checkRange(value: number | null) {
    if (value !== null && (!Number.isInteger(value) || value < 0 || value > 5)) throw new Error('权限等级范围是 0 至 5')
  }
  function protectGrant(key: SubjectKey) {
    if (key.kind === 'user' && store().users.levels.all(key.platform,key.botId,key.kind,key.id).some(row => Number(row.level) >= 4)) {
      throw Error('已有管理员权限，请通过授权工具或部署者控制台管理')
    }
  }
  function checkLevel(key: SubjectKey, value: number | null) {
    checkRange(value)
    protectGrant(key)
    if (owner(key) && value !== null && value !== level(key)) throw new Error('主人权限由接入配置管理')
  }
  function writeGrant(key: SubjectKey, value: number) {
    checkRange(value)
    const owners = config().owners || []
    const binding = accountOwners(config(), key.platform, key.botId).find(row => row.userId === key.id)
    if (owner(key)) {
      if ((binding?.role ?? 5) === value) return
      if (!binding?.botId || !updateOwners || owners.some(row => row.platform === key.platform && row.userId === key.id && !row.botId))
        throw Error('此账号使用跨实例或内置绑定，请先在机器人设置中管理绑定')
      store().users.grant.run(key.platform,key.botId,key.kind,key.id,value < 4 ? value : null)
      updateOwners(value < 4 ? owners.filter(row => row !== binding) : owners.map(row => row === binding ? {...row, role:value as 4|5} : row))
    } else {
      store().users.grant.run(key.platform,key.botId,key.kind,key.id,value)
    }
  }
  function validateLevel(key: SubjectKey, value: number) {
    checkLevel(key, value)
    if (!Number.isInteger(value) || (key.kind === 'user' && !owner(key) && ((!key.botId && value !== 0) || value >= 4))) {
      throw Error('高权限账号需要私聊验证；跨实例规则仅用于封禁')
    }
  }
  return {
    validateLevel,
    commitProfileChanges(changes: {key:SubjectKey; patch:Record<string,any>}[], persist:()=>void) {
      if (!changes.length) return persist()
      const {db} = store()
      db.exec('BEGIN IMMEDIATE')
      try {
        for (const {key,patch} of changes) {
          const table = key.kind === 'user' ? 'users' : 'channels'
          for (const [field,value] of Object.entries(patch)) {
            if (field === 'auth') { this.setLevel(key,value); continue }
            if (!['name','nickname'].includes(field) || typeof value !== 'string' || value.length > (field==='name'?256:128)) throw Error('无效的账号名称或昵称')
            db.prepare('UPDATE '+table+' SET '+field+'=? WHERE platform=? AND botId=? AND kind=? AND id=?').run(value.trim(),key.platform,key.botId,key.kind,key.id)
          }
        }
        persist()
        db.exec('COMMIT')
      } catch(error) { db.exec('ROLLBACK'); throw error }
    },
    setLevel(key: SubjectKey, value: number) {
      validateLevel(key, value)
      if (owner(key)) return
      const table = key.kind === 'user' ? store().users : store().channels
      table.grant.run(key.platform,key.botId,key.kind,key.id,value)
    },
    grantFromConsole(key: SubjectKey, value: number) {
      if (key.kind !== 'user' || !key.botId || !Number.isInteger(value)) throw Error('请选择具体机器人上的用户')
      const {db} = store()
      db.exec('BEGIN IMMEDIATE')
      try { writeGrant(key,value); db.exec('COMMIT') }
      catch (error) { db.exec('ROLLBACK'); throw error }
    },
    initialize() {
      const {db}=store()
      const ensure=db.prepare("INSERT OR IGNORE INTO users(platform,botId,kind,id) VALUES(?,?,'user',?)")
      for(const row of config().owners??[])ensure.run(row.platform,row.botId||'',row.userId)
    },
    setNickname(key: SubjectKey, nickname: string) {
      if (typeof nickname !== 'string' || nickname.length > 128) throw Error('昵称最长 128 字')
      const table = key.kind === 'user' ? 'users' : 'channels'
      return store().db.prepare('UPDATE '+table+' SET nickname=? WHERE platform=? AND botId=? AND kind=? AND id=?').run(nickname.trim(),key.platform,key.botId,key.kind,key.id).changes
    },
    authority, level,
    nickname(key: SubjectKey) {
      return String(store().db.prepare('SELECT nickname FROM users WHERE platform=? AND botId=? AND kind=? AND id=?').get(key.platform,key.botId,key.kind,key.id)?.nickname || '')
    },
    authorize(scope: Scope, actor: Incoming, userId: string, value: number, destination: Scope = scope) {
      if (!destination.platform || !destination.botId) throw Error('请选择目标机器人')
      if (typeof userId !== 'string' || !userId.trim() || userId.length > 512 || !Number.isInteger(value)) throw new Error('请提供有效的用户 ID 和权限等级')
      const key: SubjectKey = { ...destination, kind: 'user', id: userId.trim() }
      const { db, users } = store()
      db.exec('BEGIN IMMEDIATE')
      try {
        const rank = authority(scope, actor)
        const previous = users.levels.all(key.platform,key.botId,key.kind,key.id)
        const boundRank = owner(key) ? accountOwners(config(), key.platform, key.botId).find(row => row.userId === key.id)?.role ?? 5 : 0
        if (rank !== 5 && (value === 0 || previous.some(row => row.level === 0))) throw Error('只有 5 级主人可以管理黑名单')
        if (rank < 4 || boundRank >= rank || previous.some(row => Number(row.level) >= rank) || level(key) >= rank || value >= rank) throw new Error('管理员仅可为比自己权限低的账号授予低于自己的等级')
        writeGrant(key,value)
        db.exec('COMMIT')
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
    unblockUser(scope: Scope, actor: Incoming, userId: string) {
      if (authority(scope, actor) !== 5) throw Error('只有 5 级主人可以解除用户封禁')
      return store().db.prepare("UPDATE users SET level=NULL WHERE platform=? AND botId=? AND kind='user' AND id=? AND level=0")
        .run(scope.platform, scope.botId, userId).changes > 0
    },
    observe(scope: Scope, message: Incoming) {
      const { db, users, channels } = store()
      const now = Date.now()
      db.exec('BEGIN IMMEDIATE')
      try {
        users.observe.run(scope.platform, scope.botId, 'user', message.userId, message.userName || '', now)
        channels.observe.run(scope.platform, scope.botId, message.type, message.channelId, message.channelName || '', now)
        const value = authority(scope, message)
        db.exec('COMMIT')
        return value
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
    list(table: 'users' | 'channels', platform: string, botId: string, query: string, limit: number, offset: number) {
      const rows = store()[table].list.all(platform, platform, botId, botId, query, query, query, query, limit + 1, offset) as unknown as IdentityRow[]
      return { rows: rows.slice(0, limit).map(row => ({ ...row, owner: owner(row), effective: level(row) })), more: rows.length > limit }
    },
    edit(key: SubjectKey, alias: string, value: number | null) {
      checkLevel(key, value)
      if (key.kind === 'user' && value !== null && value >= 4 && !owner(key)) throw new Error('管理员身份需要私聊验证')
      const table = key.kind === 'user' ? store().users : store().channels
      table.edit.run(key.platform, key.botId, key.kind, key.id, alias, owner(key) ? null : value)
    },
    remove(key: SubjectKey) {
      protectGrant(key)
      const table = key.kind === 'user' ? store().users : store().channels
      table.remove.run(key.platform, key.botId, key.kind, key.id)
    },
    close() { closed = true; state?.db.close(); state = undefined },
  }
}
export type IdentityDirectory = ReturnType<typeof createIdentityDirectory>
