import test from 'node:test'
import assert from 'node:assert/strict'
import { readJsonBody } from '../src/host.js'

function chunkStream(chunks) {
  return {
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk
    },
  }
}

test('readJsonBody preserves 3-byte UTF-8 character split 1|2 across Buffer chunks', async () => {
  const payload = { body: '无论对面是谁。」主人补充：没有证据时既不要随便认错' }
  const raw = Buffer.from(JSON.stringify(payload), 'utf8')
  const charBytes = Buffer.from('主', 'utf8')
  const splitAt = raw.indexOf(charBytes) + 1
  assert.ok(splitAt > 1)

  const parsed = await readJsonBody(chunkStream([raw.subarray(0, splitAt), raw.subarray(splitAt)]))
  assert.deepEqual(parsed, payload)
  assert.ok(!parsed.body.includes('\ufffd'))
})

test('readJsonBody preserves 3-byte UTF-8 character split 2|1 across Buffer chunks', async () => {
  const payload = { body: '只有查到新东西才改口，否则原答案照旧并说明依据。' }
  const raw = Buffer.from(JSON.stringify(payload), 'utf8')
  const charBytes = Buffer.from('才', 'utf8')
  const splitAt = raw.indexOf(charBytes) + 2
  assert.ok(splitAt > 2)

  const parsed = await readJsonBody(chunkStream([raw.subarray(0, splitAt), raw.subarray(splitAt)]))
  assert.deepEqual(parsed, payload)
  assert.ok(!parsed.body.includes('\ufffd'))
})

test('readJsonBody handles string chunks cleanly', async () => {
  const payload = { body: '测试字符串分片传输：你好世界' }
  const text = JSON.stringify(payload)
  const mid = Math.floor(text.length / 2)

  const parsed = await readJsonBody(chunkStream([text.slice(0, mid), text.slice(mid)]))
  assert.deepEqual(parsed, payload)
})

test('readJsonBody falls back to empty object on empty or invalid JSON stream', async () => {
  assert.deepEqual(await readJsonBody(chunkStream([])), {})
  assert.deepEqual(await readJsonBody(chunkStream([Buffer.from('{bad-json', 'utf8')])), {})
})
