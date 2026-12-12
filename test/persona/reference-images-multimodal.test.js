import test from 'node:test'
import assert from 'node:assert/strict'
import { loadPersonaReferenceImages } from '../../packages/modules/persona/index.ts'

const PNG_HEADER = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13])

test('loadPersonaReferenceImages returns empty state when persona has no references', async () => {
  const result = await loadPersonaReferenceImages({
    personaId: 'alice',
    personaName: '爱丽丝',
    references: [],
    admitImage: async () => ({ type: 'image', attachment: 'att-1' }),
  })
  assert.equal(result.ok, true)
  assert.equal(result.count, 0)
  assert.equal(result.images.length, 0)
  assert.match(result.message, /未配置可用的人设参考图/)
})

test('loadPersonaReferenceImages returns up to limit image blocks on demand', async () => {
  const refs = [
    { id: '1', note: '三视图', image: PNG_HEADER },
    { id: '2', note: '立绘', image: PNG_HEADER },
    { id: '3', note: '', image: PNG_HEADER },
    { id: '4', note: '超出上限', image: PNG_HEADER },
  ]
  let seq = 0
  const result = await loadPersonaReferenceImages({
    personaId: 'alice',
    personaName: '爱丽丝',
    limit: 3,
    references: refs,
    admitImage: async () => ({ type: 'image', attachment: `att-${++seq}` }),
  })
  assert.equal(result.ok, true)
  assert.equal(result.count, 3)
  assert.equal(result.images.length, 3)
  assert.equal(result.images[0].name, 'persona-ref-1')
  assert.equal(result.images[2].name, 'persona-ref-3')
  assert.match(result.message, /3 张人设参考图/)
  assert.match(result.message, /三视图/)
})
