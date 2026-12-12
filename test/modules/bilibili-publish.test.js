import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { tempV2Dir } from '../helpers/v2-data.js'
import { createBilibiliService } from '../../packages/modules/bilibili/service.ts'
import { accountFile, writeSession } from '../../packages/modules/bilibili/session.ts'
import { apply as adapter } from '../../packages/adapters/bilibili/src/plugin.ts'

const api = (data) => Response.json({ code: 0, data })
const bvid = 'BV1xx411c7mD'
const video = (uid) => ({
  file: new Blob([uid + 'abc']),
  fileName: '一期.mp4',
  tid: 122,
  title: '视频' + uid,
  tags: ['制作', '分享'],
  copyright: 1,
})

function fixture(t, handler) {
  const dir = tempV2Dir(join(tmpdir(), 'aurabot-bili-post-'))
  const stop = new AbortController()
  t.after(() => stop.abort())
  for (const uid of ['42', '73'])
    writeSession(accountFile(uid, dir), 'DedeUserID=' + uid + '; bili_jct=csrf' + uid)
  const service = createBilibiliService({ signal: stop.signal }, dir)
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input)
    const headers = new Headers(init.headers)
    const uid = /DedeUserID=(\d+)/.exec(headers.get('cookie') ?? '')?.[1]
    assert.equal(init.redirect, 'error')
    if (url.pathname.endsWith('/nav')) {
      return api({
        mid: Number(uid),
        isLogin: true,
        uname: uid,
        wbi_img: { img_url: 'https://img/a.png', sub_url: 'https://img/b.png' },
      })
    }
    return handler(url, init, headers, uid)
  })
  return { dir, service }
}

test('关闭适配器时两个 UID 可并发发图文动态和分片投稿，各自取得回执', async (t) => {
  const uploads = new Map()
  const submissions = []
  const { service } = fixture(t, async (url, init, headers, uid) => {
    const q = url.searchParams
    if (url.hostname.endsWith('.bilivideo.com')) {
      assert.equal(headers.has('cookie'), false)
      const author = url.pathname.match(/clip(\d+)\.mp4$/)[1]
      assert.equal(headers.get('x-upos-auth'), 'auth' + author)
      const parts = uploads.get(author)
      if (q.has('uploads')) {
        assert.equal(q.get('filesize'), '5')
        assert.equal(q.get('partsize'), '2')
        return Response.json({ OK: 1, upload_id: 'upload' + author })
      }
      assert.equal(q.get('uploadId'), 'upload' + author)
      if (init.method === 'PUT') {
        const start = Number(q.get('start')),
          end = Number(q.get('end'))
        assert.equal(Number(q.get('partNumber')), parts.length + 1)
        assert.equal(Number(q.get('chunk')), parts.length)
        assert.equal(q.get('chunks'), '3')
        assert.equal(q.get('total'), '5')
        assert.equal(start, parts.length * 2)
        assert.equal(end - start, Number(q.get('size')))
        const content = await init.body.text()
        assert.equal(content, (author + 'abc').slice(start, end))
        parts.push(content)
        return new Response('MULTIPART_PUT_SUCCESS')
      }
      assert.equal(q.get('name'), '一期.mp4')
      assert.deepEqual(
        JSON.parse(init.body).parts,
        [1, 2, 3].map((partNumber) => ({ partNumber, eTag: 'etag' })),
      )
      assert.equal(parts.join(''), author + 'abc')
      return Response.json({ OK: 1 })
    }
    assert.ok(['42', '73'].includes(uid))
    if (url.pathname.endsWith('/upload_bfs')) {
      assert.equal(init.body.get('biz'), 'new_dyn')
      assert.equal(init.body.get('csrf'), 'csrf' + uid)
      const image = await init.body.get('file_up').text()
      return api({ image_url: 'https://img/' + image, image_width: 1, image_height: 2 })
    }
    if (url.pathname.endsWith('/create/dyn')) {
      const dyn = JSON.parse(init.body).dyn_req
      assert.equal(q.get('csrf'), 'csrf' + uid)
      assert.equal(dyn.scene, 2)
      assert.deepEqual(dyn.content.contents, [{ raw_text: '图文' + uid, type: 1, biz_id: '' }])
      assert.deepEqual(
        dyn.pics.map((p) => p.img_src),
        ['https://img/' + uid + 'A', 'https://img/' + uid + 'B'],
      )
      return api({ dyn_id_str: '900719925474099' + uid })
    }
    assert.equal(url.origin, 'https://member.bilibili.com')
    if (url.pathname === '/preupload') {
      assert.equal(q.get('name'), '一期.mp4')
      assert.equal(q.get('r'), 'upos')
      uploads.set(uid, [])
      return Response.json({
        OK: 1,
        endpoint: '//upos.bilivideo.com',
        upos_uri: 'upos://bucket/clip' + uid + '.mp4',
        auth: 'auth' + uid,
        biz_id: Number(uid),
        chunk_size: 2,
      })
    }
    assert.equal(url.pathname, '/x/vu/web/add/v3')
    assert.equal(q.get('csrf'), 'csrf' + uid)
    const archive = JSON.parse(init.body)
    assert.equal(archive.tag, '制作,分享')
    assert.equal(archive.tid, 122)
    assert.deepEqual(archive.videos, [
      { filename: 'clip' + uid, cid: Number(uid), title: '视频' + uid, desc: '' },
    ])
    if (uid === '73') assert.equal(archive.source, '作者授权来源')
    submissions.push(uid)
    return api({ aid: Number(uid), bvid })
  })
  await Promise.all(
    service.accounts().map(async (uid) => {
      const account = service.account(uid)
      const images = ['A', 'B'].map((s) => new Blob([uid + s], { type: 'image/png' }))
      const input = video(uid)
      if (uid === '73') Object.assign(input, { copyright: 2, source: '作者授权来源' })
      const [dynamic, archive] = await Promise.all([
        account.dynamics.publish({ text: '图文' + uid, images }),
        account.videos.submit(input),
      ])
      assert.deepEqual(dynamic, { dynamicId: '900719925474099' + uid })
      assert.deepEqual(archive, { aid: uid, bvid })
    }),
  )
  assert.deepEqual(submissions.sort(), ['42', '73'])
})

test('发布失败时保留结果确定性，上传失败不会触发投稿或更换账号', async (t) => {
  let mode = 'reject'
  const requests = []
  const { service } = fixture(t, (url, init, headers, uid) => {
    requests.push(url.pathname)
    if (url.pathname.endsWith('/create/dyn')) {
      assert.equal(uid, '42')
      if (mode === 'reject') return Response.json({ code: -403 })
      if (mode === 'broken') throw Error('connection closed')
      return api({})
    }
    if (url.pathname === '/preupload')
      return Response.json({
        OK: 1,
        auth: 'auth',
        biz_id: 42,
        chunk_size: 2,
        endpoint: mode === 'host' ? '//example.org' : '//upos.bilivideo.com',
        upos_uri: 'upos://bucket/test.mp4',
      })
    if (url.pathname === '/x/vu/web/add/v3') {
      assert.equal(uid, '42')
      if (mode === 'archiveReject') return Response.json({ code: -403 })
      if (mode === 'archiveBroken') throw Error('connection closed')
      return api({ aid: 42 })
    }
    assert.equal(url.hostname, 'upos.bilivideo.com')
    if (url.searchParams.has('uploads')) return Response.json({ OK: 1, upload_id: 'id' })
    if (init.method === 'PUT')
      return new Response(mode === 'part' ? 'error' : 'MULTIPART_PUT_SUCCESS')
    return Response.json({ OK: mode === 'merge' ? 0 : 1 })
  })
  const account = service.account('42')
  await assert.rejects(service.account('999').dynamics.publish({ text: '缺少账号' }), /重新扫码/)
  await assert.rejects(account.dynamics.publish({ images: [] }), /正文或图片/)
  await assert.rejects(account.videos.submit({ ...video('42'), copyright: 2 }), /来源/)
  assert.deepEqual(requests, [])
  for (mode of ['reject', 'broken', 'missing']) {
    await assert.rejects(account.dynamics.publish({ text: '测试' }), {
      outcome: mode === 'reject' ? 'rejected' : 'unknown',
    })
  }
  assert.equal(requests.length, 3)
  for (mode of ['host', 'part', 'merge'])
    await assert.rejects(account.videos.submit(video('42')), /上传地址无效|未确认/)
  const archivePath = '/x/vu/web/add/v3'
  assert.ok(!requests.includes(archivePath))
  for (mode of ['archiveReject', 'archiveBroken', 'archiveMissing']) {
    await assert.rejects(account.videos.submit(video('42')), {
      outcome: mode === 'archiveReject' ? 'rejected' : 'unknown',
    })
  }
  assert.equal(requests.filter((path) => path === archivePath).length, 3)
})

test('分片上传中退出账号会停止该投稿，另一个 UID 仍可正常发布', async (t) => {
  const { service } = fixture(t, (url, init, headers, uid) => {
    if (url.pathname === '/preupload')
      return Response.json({
        OK: 1,
        auth: 'auth',
        biz_id: 42,
        chunk_size: 2,
        endpoint: '//upos.bilivideo.com',
        upos_uri: 'upos://bucket/test.mp4',
      })
    if (url.searchParams.has('uploads')) return Response.json({ OK: 1, upload_id: 'id' })
    if (init.method === 'PUT') {
      assert.equal(url.searchParams.get('partNumber'), '1')
      service.forget('42')
      return new Response('MULTIPART_PUT_SUCCESS')
    }
    assert.equal(url.pathname, '/x/dynamic/feed/create/dyn')
    assert.equal(uid, '73')
    return api({ dyn_id_str: '73' })
  })
  await assert.rejects(service.account('42').videos.submit(video('42')), { name: 'AbortError' })
  assert.deepEqual(service.accounts(), ['73'])
  assert.deepEqual(await service.account('73').dynamics.publish({ text: '进度' }), {
    dynamicId: '73',
  })
})

test('两个适配器实例用各自 selfId 回复同一用户，关闭后仍能选择两个 UID 发布', async (t) => {
  const sent = []
  const { service, dir } = fixture(t, (url, init, headers, uid) => {
    if (url.pathname.includes('/x/msgfeed/')) return api({ items: [], cursor: { is_end: true } })
    if (url.pathname.endsWith('/new_sessions')) return api({ session_list: [] })
    if (url.pathname.endsWith('/send_msg')) {
      assert.equal(init.body.get('csrf'), 'csrf' + uid)
      assert.equal(init.body.get('msg[sender_uid]'), uid)
      assert.equal(init.body.get('msg[receiver_id]'), '99')
      assert.equal(JSON.parse(init.body.get('msg[content]')).content, '回复' + uid)
      sent.push(uid)
      return api({ msg_key: uid })
    }
    assert.equal(url.pathname, '/x/dynamic/feed/create/dyn')
    assert.equal(url.searchParams.get('csrf'), 'csrf' + uid)
    return api({ dyn_id_str: uid })
  })
  await Promise.all(
    ['42', '73'].map(async (uid) => {
      const stop = new AbortController()
      t.after(() => stop.abort())
      await adapter(
        {
          instanceId: 'instance' + uid,
          require: () => service,
          on() {},
          dataDir: (...p) => join(dir, uid, ...p),
          async adapter(spec) {
            const bot = await spec.connect({}, { signal: stop.signal, emitMessage() {} })
            await bot.sendPrivateMessage('99', '回复' + uid)
            await spec.disconnect(bot)
          },
        },
        { selfId: uid, requestTimeout: 3000, pollInterval: 60000, ignoreOfflineMessages: true },
      )
    }),
  )
  assert.deepEqual(sent.sort(), ['42', '73'])
  for (const uid of service.accounts())
    assert.deepEqual(await service.account(uid).dynamics.publish({ text: '已断开' }), {
      dynamicId: uid,
    })
})

test('新服务仅从本地恢复两个 UID，按发布账号和完整动态 ID 删除', async (t) => {
  const deleted = []
  const dynamicId = '90071992547409931'
  const { dir } = fixture(t, (url, init, headers, uid) => {
    assert.equal(url.pathname, '/x/dynamic/feed/operate/remove')
    assert.equal(init.method, 'POST')
    assert.equal(url.searchParams.get('csrf'), 'csrf' + uid)
    assert.deepEqual(JSON.parse(init.body), { dyn_id_str: dynamicId })
    deleted.push(uid)
    return uid === '42' ? api({}) : Response.json({ code: 4101144 })
  })
  const controller = new AbortController()
  t.after(() => controller.abort())
  const restored = createBilibiliService({ signal: controller.signal }, dir)
  assert.deepEqual(restored.accounts().sort(), ['42', '73'])
  await assert.rejects(restored.account('42').dynamics.remove('bad'), /动态 ID/)
  await assert.rejects(restored.account('73').dynamics.remove(dynamicId), { outcome: 'rejected' })
  await restored.account('42').dynamics.remove(dynamicId)
  assert.deepEqual(deleted, ['73', '42'])
})
