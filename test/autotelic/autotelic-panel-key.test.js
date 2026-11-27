// 自驱引擎设置写在 ext.autotelic 下。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readClientSource } from '../helpers/client-source.js'

const CLIENT = () => readClientSource()

test('面板写自驱设置用 ext.autotelic，不再带末尾点', () => {
  const src = CLIENT()
  assert.match(src, /const A = 'ext\.autotelic'/)
  assert.doesNotMatch(src, /const A = 'ext\.autotelic\.'/)
})
