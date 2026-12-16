import test from 'node:test'
import assert from 'node:assert/strict'
import { obsoleteBetas } from '../../.github/scripts/prune-betas.mjs'

const tag = 'v2.0.0-beta.45'
const row = (tag_name, id = 1) => ({ tag_name, id, prerelease: true, draft: false, assets: [] })
const asset = name => ({ name, digest: 'sha256:' + 'a'.repeat(64), state: 'uploaded', size: 123 })
function fixture() {
  const current = row(tag, 45)
  current.assets = [
    asset('aurabot-2.0.0-beta.45.tgz'),
    ...['model.onnx', 'vocab.txt', 'LICENSE.txt', 'README.md'].map(n => asset('debouncer-small-' + n)),
  ]
  return [current, { ...row('v2-latest'), assets: [asset('aurabot.tgz')] }, row('v2.0.0-beta.44', 44)]
}

test('only remove older numeric 2.0.0 beta releases, never aliases, drafts or stable releases', () => {
  const rows = [
    ...fixture(), row('v2.0.0-beta.9', 9), row('v2-development'), row('v2.0.0'), row('v1.3.2'),
    row('v2.0.1-beta.1'), row('v2.0.0-beta.1-extra'), row('v2.0.0-rc.1'),
    { ...row('v2.0.0-beta.42'), prerelease: false }, { ...row('v2.0.0-beta.43'), draft: true },
  ]
  assert.deepEqual(obsoleteBetas(rows, tag).map(r => r.id), [44, 9])
  assert.deepEqual(obsoleteBetas(rows, 'v2.0.0'), [])
  assert.deepEqual(obsoleteBetas([...rows, row('v2.0.0-beta.100')], tag), [])
  assert.deepEqual(obsoleteBetas(rows.slice(0, 2), tag), [])
})

test('incomplete releases and stale installers prevent all cleanup', () => {
  for (const change of [
    rows => rows.shift(),
    rows => rows[0].assets.pop(),
    rows => { rows[0].assets[0].state = 'new' },
    rows => { rows[1].assets[0].digest = 'sha256:' + 'b'.repeat(64) },
  ]) {
    const rows = fixture()
    change(rows)
    assert.throws(() => obsoleteBetas(rows, tag))
  }
})
