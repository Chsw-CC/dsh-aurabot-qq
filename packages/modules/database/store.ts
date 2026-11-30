import { DatabaseSync } from 'node:sqlite'

export function openIdentityGroups(path: string) {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout=3000')
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS identity_groups(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS linked_accounts(platform TEXT NOT NULL,id TEXT NOT NULL,
      groupId INTEGER NOT NULL REFERENCES identity_groups(id) ON DELETE CASCADE,PRIMARY KEY(platform,id));`)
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
  }
}
