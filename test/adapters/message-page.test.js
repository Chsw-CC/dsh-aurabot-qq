import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Bot, UnsupportedApiError } from '../../src/core/bot/index.ts'
import { OneBotBot } from '../../packages/adapters/qq/onebot-v11/src/bot.ts'

test('历史分页兼容已有数组适配器和只实现分页的新适配器', async () => {
  const rows = [{ id: '1' }]
  class ArrayBot extends Bot {
    async getMessageList() {
      return rows
    }
  }
  class PageBot extends Bot {
    async getMessagePage() {
      return { data: rows, next: '2' }
    }
  }
  assert.deepEqual(await new ArrayBot().getMessagePage('room'), { data: rows })
  assert.deepEqual(await new PageBot().getMessageList('room'), rows)
  await assert.rejects(new Bot().getMessagePage('room'), UnsupportedApiError)
})

test('OneBot 历史按游标向前分页，兼容包含游标本身的网关', async () => {
  const rows = [1, 2, 3, 4, 5].map((i) => ({ id: String(i), createdAt: i }))
  const bot = Object.create(OneBotBot.prototype)
  bot.callApi = async (action, params) => {
    assert.equal(action, 'get_friend_msg_history')
    assert.equal(params.user_id, 'user')
    return {
      messages: rows
        .filter((r) => !params.message_id || +r.id <= params.message_id)
        .slice(-params.count),
    }
  }
  bot.projectMessage = async (row) => row
  const query = { address: 'user', limit: 2, order: 'desc' }
  const first = await bot.getMessagePage('user', query)
  assert.deepEqual(
    first.data.map((r) => r.id),
    ['5', '4'],
  )
  const second = await bot.getMessagePage('user', { ...query, next: first.prev })
  assert.deepEqual(
    second.data.map((r) => r.id),
    ['3', '2'],
  )
  const last = await bot.getMessagePage('user', { ...query, next: second.prev })
  assert.deepEqual(
    last.data.map((r) => r.id),
    ['1'],
  )
  assert.equal(last.prev, undefined)
})
