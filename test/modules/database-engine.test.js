import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { $ } from 'minato'
import { createIdentityDirectory } from '../../src/core/store/identity.ts'
import { startDatabase } from '../../packages/modules/database/engine.ts'
import { cleanupDir } from '../helpers/cleanup.js'

for (const journal of [false, true])
  test('Minato 合约、身份扩展、事务与重开 · ' + (journal ? 'journal' : 'SQLite'), async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'aurabot-database-contract-'))
    const path = join(dir, 'identity.sqlite')
    const directory = createIdentityDirectory(
      () => path,
      () => ({}),
    )
    const batches = []
    let fail = false
    const backend = journal
      ? {
          path: ':memory:',
          restore(run) {
            for (const batch of batches) for (const args of batch) run(...args)
          },
          commit(batch) {
            if (fail) throw Error('journal offline')
            batches.push(structuredClone(batch))
          },
        }
      : { path: join(dir, 'plugin.sqlite') }
    let engine = await startDatabase(backend, path, directory)
    await directory.observe(
      { platform: 'qq', botId: 'bot' },
      { type: 'private', channelId: 'user', userId: 'user', userName: '账号名' },
    )
    t.after(async () => {
      await engine.close()
      directory.close()
      cleanupDir(dir)
    })
    function register(db) {
      db.extend('metrics', { id: 'unsigned', n: 'integer', tag: 'string' }, { autoInc: true })
      db.extend('user', { color: 'string' })
    }
    const db = engine.service
    register(db)
    const first = await db.create('metrics', { n: 7, tag: 'a' })
    await db.upsert('metrics', [
      { id: first.id, n: 8, tag: 'b' },
      { id: 2, n: 12, tag: 'c' },
    ])
    assert.equal(await db.eval('metrics', (r) => $.sum(r.n)), 20)
    assert.deepEqual(
      await db
        .select('metrics', { n: { $gte: 8 } })
        .orderBy('n', 'desc')
        .limit(1)
        .project(['tag'])
        .execute(),
      [{ tag: 'c' }],
    )
    await db.set(
      'user',
      { id: 'user' },
      { name: '更新名称', nickname: '称呼', color: 'red', auth: 2 },
    )
    assert.equal((await db.get('user', { id: 'user' }))[0].name, '更新名称')
    assert.equal(
      directory.nickname({ platform: 'qq', botId: 'bot', id: 'user', kind: 'user' }),
      '称呼',
    )
    assert.equal((await db.get('user', { auth: 2 }))[0].color, 'red')
    await assert.rejects(db.set('user', { id: 'user' }, { auth: 5 }))
    await assert.rejects(
      db.withTransaction(async (tx) => {
        await tx.create('metrics', { id: 3, n: 1 })
        throw Error('cancel')
      }),
      /cancel/,
    )
    assert.deepEqual(await db.get('metrics', { id: 3 }), [])
    await db.withTransaction(async (tx) => {
      await tx.set('metrics', { id: 2 }, { n: 14 })
    })
    if (journal) {
      fail = true
      await assert.rejects(db.create('metrics', { id: 4, n: 1 }), /offline/)
      fail = false
      assert.deepEqual(await db.get('metrics', { id: 4 }), [])
    }
    await engine.close()
    engine = await startDatabase(backend, path, directory)
    register(engine.service)
    assert.equal((await engine.service.get('metrics', { id: 2 }))[0].n, 14)
    assert.equal((await engine.service.get('user', { id: 'user' }))[0].color, 'red')
    assert.equal((await engine.service.remove('metrics', { id: 2 })).removed, 1)
  })
