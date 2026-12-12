import test from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { tempV2Dir } from '../helpers/v2-data.js'
import { createBilibiliService } from '../../packages/modules/bilibili/service.ts'
import { accountFile, writeSession } from '../../packages/modules/bilibili/session.ts'
import { feedItem, createFeedMonitor } from '../../packages/modules/bilibili/feed.ts'

const tick = () => new Promise((resolve) => setImmediate(resolve))
function post(id, seconds = 5) {
  return {
    id_str: String(id),
    type: 'DYNAMIC_TYPE_DRAW',
    modules: {
      module_author: { mid: 123456, name: '作者', pub_ts: Math.floor(Date.now() / 1000) + seconds },
      module_dynamic: {
        major: {
          opus: {
            title: '标题',
            summary: { text: '文字' },
            pics: [{ url: '//i0.hdslb.com/a.jpg' }, { url: 'https://other.com/no.jpg' }],
          },
        },
      },
    },
  }
}
function fixture() {
  const stop = new AbortController()
  const tasks = new Set(),
    events = []
  const host = {
    signal: stop.signal,
    root: { config: { enabled: true } },
    logger: { warn() {}, debug() {} },
    parallel: async (event, data) => {
      assert.equal(event, 'bilibili/feed-update')
      events.push(data)
    },
    setTimeout(fn, delay) {
      const job = { fn, delay }
      tasks.add(job)
      return () => tasks.delete(job)
    },
  }
  async function run() {
    const job = tasks.values().next().value
    tasks.delete(job)
    await job.fn()
    return job.delay
  }
  return { host, events, stop, tasks, run }
}
test('关注流使用服务登录态，首次静默，带基线翻页，按时间去重，退出时停用', async (t) => {
  const { host, events, stop, tasks, run } = fixture()
  const root = tempV2Dir(join(tmpdir(), 'aura-feed-'))
  host.dataDir = () => root
  writeSession(accountFile('42', root), 'DedeUserID=42; SESSDATA=fake; bili_jct=csrf')
  const service = createBilibiliService(host, root)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    assert.match(new Headers(init.headers).get('cookie'), /DedeUserID=42/)
    const url = new URL(input)
    const api = (data) => Response.json({ code: 0, data })
    if (url.pathname.endsWith('/nav')) return api({ mid: 42, isLogin: true })
    if (url.pathname === '/x/relation') return api({ attribute: 6 })
    assert.equal(url.pathname, '/x/polymer/web-dynamic/v1/feed/all')
    calls.push([url.searchParams.get('update_baseline'), url.searchParams.get('offset')])
    if (calls.length === 1) return api({ items: [post(1, -100)], update_baseline: 'base1' })
    if (calls.length === 2)
      return api({
        items: [post('90071992547409939', 10)],
        has_more: true,
        offset: 'o2',
        update_baseline: 'base2',
      })
    if (calls.length === 3)
      return api({ items: [post(2), post(1, -100)], update_baseline: 'unused' })
    return api({ items: [post(2), post(3, -500)], update_baseline: 'base3' })
  })
  t.after(() => stop.abort())
  const api = service.account('42')
  assert.equal(await api.internal('isFollowing', { uid: '123456' }), true)
  const off = api.dynamics.watch(),
    second = service.account('42').dynamics.watch()
  await tick()
  assert.equal(tasks.size, 1)
  assert.deepEqual(events, [])
  assert.equal(await run(), 60000)
  assert.deepEqual(
    events.map((r) => r.dynamicId),
    ['2', '90071992547409939'],
  )
  assert.deepEqual(events[0].images, ['https://i0.hdslb.com/a.jpg'])
  assert.equal(events[0].accountUid, '42')
  assert.equal(events[0].text, '标题\n文字')
  off()
  off()
  await run()
  assert.equal(events.length, 2)
  assert.deepEqual(calls, [
    [null, null],
    ['base1', null],
    ['base1', 'o2'],
    ['base2', null],
  ])
  service.forget('42')
  await run()
  assert.equal(calls.length, 4)
  second()
  assert.equal(tasks.size, 0)
})
test('空列表可作基线，接口异常后退避，两个账号互不影响', async () => {
  const { host, events, run, stop } = fixture()
  const counts = {}
  const m = createFeedMonitor(host, async (uid) => {
    const n = (counts[uid] = (counts[uid] || 0) + 1)
    if (n === 1) return { items: [] }
    if (uid === '1' && n === 2) throw Error('offline')
    return { items: [post(2)] }
  })
  m.watch('1')
  m.watch('2')
  await tick()
  await run()
  await run()
  assert.deepEqual(
    events.map((e) => e.accountUid),
    ['2'],
  )
  assert.equal(await run(), 120000)
  assert.deepEqual(
    events.map((e) => e.accountUid),
    ['2', '1'],
  )
  stop.abort()
  await run()
  assert.equal(counts['2'], 2)
})
test('释放期间未完成的请求不会投递或重新启动', async () => {
  const { host, tasks, events, run } = fixture()
  let resolve
  const m = createFeedMonitor(host, () => new Promise((next) => (resolve = next)))
  const off = m.watch('1')
  resolve({ items: [] })
  await tick()
  const pending = run()
  off()
  resolve({ items: [post(4)] })
  await pending
  assert.equal(events.length, 0)
  assert.equal(tasks.size, 0)
})
test('兼容传统图文和纯文字，过滤异常地址和缺少作者的记录', () => {
  const item = post(8)
  item.modules.module_dynamic = {
    desc: { text: '文字' },
    major: { draw: { items: [{ src: 'http://i1.hdslb.com/img' }, { src: 'file:///secrets' }] } },
  }
  assert.deepEqual(feedItem('1', item).images, ['https://i1.hdslb.com/img'])
  delete item.modules.module_dynamic.major
  assert.equal(feedItem('1', item).text, '文字')
  delete item.modules.module_author
  assert.equal(feedItem('1', item), undefined)
})
