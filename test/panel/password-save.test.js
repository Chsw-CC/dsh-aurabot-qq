import test from 'node:test'
import assert from 'node:assert/strict'
import { copySecretFlags, maskSecretFields } from '../../client/core/api/api.ts'
import { findMissingRequiredFields } from '../../client/tabs/system/required-fields.ts'
import { publicPluginSettings } from '../../src/core/config/plugin-settings.ts'

const id = 'shangxueink/steam-friend-status'
const fields = [{ key: 'SteamApiKey', label: 'Steam Web API Key', type: 'password', required: true }]
const schemas = new Map([[id, fields]])
const snapshot = (settings) => ({ ext: publicPluginSettings({ [id]: settings }, schemas) })

test('首次保存密码后，提交路径只含密码本身也能同步启动校验标记', () => {
  const draft = snapshot({})
  const saved = draft.ext[id]
  assert.equal(findMissingRequiredFields(fields, saved).length, 1)
  for (const key of ['first', 'changed', '']) {
    const snap = snapshot({ SteamApiKey: key })
    saved.SteamApiKey = snap.ext[id].SteamApiKey
    copySecretFlags(draft, snap)
    maskSecretFields(draft)
    assert.deepEqual(saved, { SteamApiKey: '', SteamApiKeySet: Boolean(key) })
    assert.equal(findMissingRequiredFields(fields, saved).length, key ? 0 : 1)
  }
})

test('保存中继续编辑时只遮盖已提交的密码，保留新输入和主动清空', () => {
  const submitted = { ext: { [id]: { SteamApiKey: 'first' } } }
  const snap = snapshot(submitted.ext[id])
  for (const value of ['first', 'changed', null]) {
    const current = { ext: { [id]: { SteamApiKey: value, interval: 90 } } }
    copySecretFlags(current, snap)
    maskSecretFields(current, submitted)
    assert.deepEqual(current.ext[id], {
      SteamApiKey: value === 'first' ? '' : value,
      SteamApiKeySet: true,
      interval: 90,
    })
    assert.equal(findMissingRequiredFields(fields, current.ext[id]).length, value === null ? 1 : 0)
  }
})

test('实例的密码标记独立同步，保存期间新增的实例不会丢失输入', () => {
  const row = (id, key) => ({ id, config: { SteamApiKey: key } })
  const submitted = { instances: [row('a', 'first')] }
  const current = { instances: [row('a', 'first'), row('b', 'second')] }
  const snap = snapshot(submitted).ext[id]
  snap.otherSet = true
  copySecretFlags(current, snap)
  current.instances[1].config.SteamApiKeySet = false
  maskSecretFields(current, submitted)
  assert.equal(Object.hasOwn(current, 'otherSet'), false)
  assert.deepEqual(current.instances[0].config, { SteamApiKey: '', SteamApiKeySet: true })
  assert.deepEqual(current.instances[1].config, { SteamApiKey: 'second', SteamApiKeySet: false })
})
