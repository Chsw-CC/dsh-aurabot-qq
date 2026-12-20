import test from 'node:test'
import assert from 'node:assert/strict'
import { normalize } from '../../src/core/config/index.ts'
import { bindProfile } from '../../src/core/service/profile-scope.ts'
import { createSessionModels } from '../../packages/modules/chat/session/models.ts'

const sel = (model, reasoningEffort = '') => ({ provider: 'fake', model, reasoningEffort })

function makeModels(cfg, { dsh = {}, available = ['fake-1', 'm-pdef', 'm-owner'] } = {}) {
  return createSessionModels({
    dsh,
    getConfig: () => cfg,
    availableModels: () => available.map((model) => ({ provider: 'fake', model })),
    hooks: {},
    controller: () => ({ agents: {} }),
    log: { debug() {} },
    resolveBot: () => ({ platform: 'qq', id: 'adapter-onebot', selfId: 'BOT' }),
  })
}

const privateChat = (userId) => ({
  kind: 'private',
  userId: String(userId),
  groupId: '',
  chatId: `private:${userId}#qq/adapter-onebot`,
  platform: 'qq',
  botId: 'adapter-onebot',
})

test('私聊按当前设置的聊天模型选模，不受运行方案模型覆盖', () => {
  const cfg = normalize({
    model: { provider: 'fake', model: 'fake-1' },
    chatModels: { privateDefault: sel('m-pdef'), privates: { 111: sel('m-owner') } },
    runtimeProfiles: [{
      id: 'p-1', name: '方案1', persona: '', proxy: '', isolate: [], services: {},
      model: 'fake::m-pdef',
      bindings: [{ platform: 'qq', botId: 'adapter-onebot', groupId: '' }],
    }],
  })
  const models = makeModels(cfg)
  const chat = privateChat(111)

  // 即使运行方案在作用域里绑定了方案模型，也应用「按聊天选模型」的当前设置。
  bindProfile(cfg, chat)(() => {
    assert.equal(models.targetModel(chat).model, 'm-owner')
  })
})

test('私聊没有单独设置时用所有私聊默认，而不是运行方案模型', () => {
  const cfg = normalize({
    model: { provider: 'fake', model: 'fake-1' },
    chatModels: { privateDefault: sel('m-pdef') },
    runtimeProfiles: [{
      id: 'p-1', name: '方案1', persona: '', proxy: '', isolate: [], services: {},
      model: 'fake::m-owner',
      bindings: [{ platform: 'qq', botId: 'adapter-onebot', groupId: '' }],
    }],
  })
  const models = makeModels(cfg)
  const chat = privateChat(222)

  bindProfile(cfg, chat)(() => {
    assert.equal(models.targetModel(chat).model, 'm-pdef')
  })
})

test('群聊绑定单独方案时仍按当前聊天模型设置选模', () => {
  const cfg = normalize({
    model: { provider: 'fake', model: 'fake-1' },
    chatModels: { groups: { 777: sel('m-g777') } },
    runtimeProfiles: [{
      id: 'p-1', name: '方案1', persona: '', proxy: '', isolate: [], services: {},
      model: 'fake::m-owner',
      bindings: [{ platform: 'qq', botId: 'adapter-onebot', groupId: '777' }],
    }],
  })
  const models = makeModels(cfg, { available: ['fake-1', 'm-owner', 'm-g777'] })
  const chat = {
    kind: 'group', userId: '123', groupId: '777',
    chatId: 'group:777#qq/adapter-onebot', platform: 'qq', botId: 'adapter-onebot',
  }

  bindProfile(cfg, chat)(() => {
    assert.equal(models.targetModel(chat).model, 'm-g777')
  })
})
