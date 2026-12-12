import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createImageNotes,
  stripImageNotes,
  classifyImages,
} from '../../../packages/modules/chat/media/image-notes.ts'

const image = (text) => ({ type: 'image', data: Buffer.from(text).toString('base64') })
test('按原图哈希记表情，原样重复的普通图保留；序号按本次实际附图计算', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'aura-image-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'labels.json')
  const notes = createImageNotes(path)
  notes.remember(Buffer.from('rawGif'), Buffer.from('compressed'), false, '')
  const content = [image('screenshot'), image('compressed')]
  const turn = notes.prepare(content)
  assert.equal(turn.count, 2)
  const raw = '<message>你好</message><sticker-note image="2" description="猫猫眨眼"/>'
  assert.equal(stripImageNotes(raw), '<message>你好</message>')
  turn.complete(raw)
  assert.equal(notes.prepare(content).count, 1)
  const next = createImageNotes(path).prepare([image('rawGif'), image('screenshot')])
  assert.match(next.blocks[0].text, /猫猫眨眼/)
  assert.equal(next.blocks[1].type, 'image')
  assert.equal(createImageNotes().prepare(content).count, 2)
  assert.match(classifyImages, /GIF 九宫格/)
})

test('不提交和越界描述不污染缓存，平台已标注表情可回退到平台说明', () => {
  const notes = createImageNotes()
  const content = [image('abc')]
  notes.prepare(content)
  notes.prepare(content).complete('<sticker-note image="9" description="不对应"/>')
  assert.equal(notes.prepare(content).count, 1)
  notes.remember(Buffer.from('abc'), Buffer.from('abc'), true, '点赞')
  notes.prepare(content).complete('好')
  assert.match(notes.prepare(content).blocks[0].text, /点赞/)
})
