import { test } from 'node:test'
import assert from 'node:assert/strict'
import { noticeText } from '../../../src/chat/reply/notices/index.ts'
import { chatNotice } from '../../../packages/adapters/qq/onebot-v11/src/notices.ts'

const opts = {
  selfId: '1',
  platform: 'qq',
  botId: 'adapter-onebot',
  name: (q) => `U${q}`,
  ownMessage: (id) => id === '7',
  faceName: (id) => ({ 124: 'OK', 13: '呲牙' })[id],
}
const n = (e) => {
  const ev = chatNotice({ post_type: 'notice', group_id: 9, ...e })
  return ev ? noticeText(ev, opts) : null
}

test('常见群事件翻成一句话', () => {
  assert.deepEqual(n({ notice_type: 'group_recall', user_id: 2, operator_id: 2 }), {
    chatId: 'group:9#qq/adapter-onebot',
    text: 'U2撤回了一条消息',
  })
  assert.equal(
    n({ notice_type: 'group_recall', user_id: 2, operator_id: 3 }).text,
    'U3撤回了U2的一条消息',
  )
  assert.equal(
    n({ notice_type: 'group_ban', sub_type: 'ban', user_id: 1, operator_id: 3, duration: 600 })
      .text,
    'U3禁言了你 10 分钟',
  )
  assert.equal(
    n({ notice_type: 'group_ban', sub_type: 'lift_ban', user_id: 2, operator_id: 3 }).text,
    'U3解除了U2的禁言',
  )
  assert.equal(
    n({ notice_type: 'group_decrease', sub_type: 'kick', user_id: 2, operator_id: 3 }).text,
    'U3把U2踢出了群',
  )
  assert.equal(
    n({ notice_type: 'group_decrease', sub_type: 'leave', user_id: 2, operator_id: 2 }).text,
    'U2退群了',
  )
  assert.equal(
    n({ notice_type: 'essence', sub_type: 'add', sender_id: 2, operator_id: 3 }).text,
    'U3把U2的消息设为精华',
  )
  assert.equal(
    n({ notice_type: 'notify', sub_type: 'group_name', user_id: 3, name_new: '新群名' }).text,
    'U3把群名改成了「新群名」',
  )
})

test('私聊事件落到对方的聊天', () => {
  const ev = chatNotice({
    post_type: 'notice',
    notice_type: 'friend_recall',
    user_id: 2,
    message_id: 5,
  })
  assert.deepEqual(noticeText(ev, opts), {
    chatId: 'private:2#qq/adapter-onebot',
    text: '对方撤回了一条消息',
  })
})

test('不用告诉她的不翻', () => {
  assert.equal(n({ notice_type: 'group_recall', user_id: 1, operator_id: 1 }), null)
  assert.equal(
    n({ notice_type: 'group_msg_emoji_like', sub_type: 'add', user_id: 2, message_id: 8 }),
    null,
  )
  assert.equal(n({ notice_type: 'notify', sub_type: 'input_status', user_id: 2 }), null)
  assert.equal(chatNotice({ post_type: 'message' }), undefined)
})

test('表情回应：is_add 与 sub_type 两种写法', () => {
  const base = { notice_type: 'group_msg_emoji_like', user_id: 2, message_id: 7 }
  assert.equal(
    n({ ...base, is_add: true, likes: [{ emoji_id: '124' }, { emoji_id: '13' }] }).text,
    'U2给你的消息点了表情回应（OK、呲牙）',
  )
  assert.equal(
    n({ ...base, is_add: true, likes: [{ emoji_id: '999' }] }).text,
    'U2给你的消息点了表情回应（表情999）',
  )
  assert.equal(n({ ...base, is_add: false }), null)
  assert.equal(
    n({ ...base, sub_type: 'add', likes: [{ emoji_id: '124' }] }).text,
    'U2给你的消息点了表情回应（OK）',
  )
})

test('戳一戳与群文件翻成标准通知', () => {
  assert.deepEqual(
    chatNotice({
      post_type: 'notice',
      notice_type: 'notify',
      sub_type: 'poke',
      sender_id: 5,
      user_id: 5,
      target_id: 1,
    }),
    { type: 'private', channelId: '5', userId: '5', action: 'poke', targetId: '1', value: '' },
  )
  assert.deepEqual(
    chatNotice({
      post_type: 'notice',
      notice_type: 'notify',
      sub_type: 'poke',
      group_id: 0,
      self_id: 1,
      sender_id: 1,
      target_id: 5,
    }),
    { type: 'private', channelId: '5', userId: '1', action: 'poke', targetId: '5', value: '' },
  )
  assert.equal(
    chatNotice({
      post_type: 'notice',
      notice_type: 'group_upload',
      group_id: 9,
      user_id: 2,
      file: { name: 'a.txt', size: 3 },
    }).file.name,
    'a.txt',
  )
})
