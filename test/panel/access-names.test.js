import test from 'node:test'
import assert from 'node:assert/strict'
import { loadPanel } from '../helpers/panel-render.js'
import { registerPermissionRoutes } from '../../packages/app/panel/system/permissions.ts'

test('名单按账号匹配昵称，同 ID 多个名称时保留 ID，缺少名称时每个账号只查询一次', async () => {
  const routes = new Map()
  const a = { platform: 'qq', botId: 'a' }
  const b = { platform: 'qq', botId: 'b' }
  const requests = []
  const access = {
    privateUsers: [
      { ...a, id: '1' },
      { ...b, id: '1' },
      { platform: 'qq', id: '1' },
      { ...b, id: '2' },
      { ...b, id: '3' },
      { ...a, id: '*' },
    ],
    groups: [
      { ...a, id: '1' },
      { ...b, id: 'foo:*' },
    ],
  }
  registerPermissionRoutes({
    http: { route: (key, handler) => routes.set(key, handler) },
    getConfig: () => ({ inboundAccess: access }),
    directory: {
      labelsFor: (_, users) =>
        users
          ? [
              { ...a, id: '1', label: '小白' },
              { ...b, id: '1', label: '小蓝' },
            ]
          : [{ ...a, id: '1', label: '讨论组' }],
    },
    bots: {
      list: () =>
        ['a', 'b'].map((id) => ({
          id,
          platform: 'qq',
          status: 'online',
          getFriendList: async () => {
            requests.push(id)
            return [
              { id: '2', name: '小红' },
              { id: '9', name: '未列入名单' },
            ]
          },
          getGuildList: async () => {
            requests.push('群')
          },
        })),
    },
  })
  const result = await routes.get('/permissions/access-names')()
  assert.deepEqual(requests, ['b'])
  assert.deepEqual(result.names, {
    '[true,"qq","a","1"]': '小白',
    '[true,"qq","b","1"]': '小蓝',
    '[true,"qq","b","2"]': '小红',
    '[false,"qq","a","1"]': '讨论组',
  })
})

test('私聊提示区分实例、白名单、房间开关和调试模式，不更改权限', () => {
  const { privateAccessHint: hint } = loadPanel(['privateAccessHint']).panelTest
  const bot = { id: 'a', platform: 'qq', instance: 'onebot', status: 'online' }
  const cfg = {
    enabled: true, chat: { triggers: { private: true } }, owners: [{ platform: 'qq', botId: 'a', userId: '1' }],
    inboundAccess: { limitPrivate: true, privateUsers: [{ platform: 'qq', botId: 'a', id: '2' }], blockedUsers: [] },
  }
  const check = patch => hint({ ...cfg, ...patch }, bot, '2')
  assert.match(check({}), /无需开启调试/)
  assert.match(check({ debug: true }), /不向平台发送/)
  assert.match(check({ adapterRanges: { onebot: { private: false } } }), /实例关闭/)
  assert.match(check({ chatRooms: { '["qq","private","2"]': { chat: { triggers: { private: false } } } } }), /关闭了私聊回复/)
  assert.match(hint(cfg, bot, '3'), /未放行/)
  assert.equal(cfg.inboundAccess.privateUsers.length, 1)
})
