import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMessageMedia } from '../../../packages/modules/chat/media/context.ts'

const room = { chatId: 'group:777#qq/adapter-onebot', groupId: '777', kind: 'group' }
const now = Date.now()
function png(index) {
  const bytes = Buffer.from('89504e470d0a1a0a0000000d494844520000000100000001', 'hex')
  return {
    type: 'img',
    attrs: { url: 'base64://' + Buffer.concat([bytes, Buffer.from([index])]).toString('base64') },
  }
}
function row(mid, uid, media = [], text = '[图片]') {
  return {
    mid: String(mid),
    uid,
    nick: '群友' + uid,
    t: now + mid,
    media,
    mediaCount: media.length,
    text,
  }
}
function prompt(entries, trigger, limit = 8) {
  const account = { images: { get: () => [] } }
  const groupBuf = new Map([[room.chatId, entries]])
  const { groupPrompt } = createMessageMedia({
    currentMedia: () => account,
    getConfig: () => ({}),
    bot: () => ({ platform: 'qq', selfId: 'bot' }),
    store: {},
    groups: { groupBuf, groupNames: new Map(), groupRefs: new Map(), groupEngagedRun: new Map() },
    log: { debug() {} },
    faces: {},
    activity: {},
    sentIds: new Set(),
  })
  return groupPrompt(room, 'must', limit, 0, [trigger])
}
const pictures = (result) =>
  result.images.filter((block) => block.type === 'image').map((block) => block.data)
const labels = (result) =>
  result.images
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n')

test('群聊把同一人的八张连图依次交给模型，群友插话和同毫秒的提问保留各自来源', async () => {
  const series = Array.from({ length: 8 }, (_, i) => row(i + 1, '甲', [png(i)]))
  const aside = row(5, '乙', [png(90)])
  const question = row(8, '甲', [], '这几个角色有什么不同？')
  const result = await prompt(
    [...series.slice(0, 4), aside, ...series.slice(4), question],
    question,
  )
  assert.deepEqual(
    pictures(result),
    series.map((x) => x.media[0].attrs.url.slice(9)),
  )
  assert.match(labels(result), /发送者 群友甲\(甲\)，共收到 8 张/)
  assert.doesNotMatch(labels(result), /群友乙/)
  const rows = result.text.split('\n').filter((line) => line.startsWith('<message '))
  assert.match(rows[9], /^<message id="8" userId="甲" time="[^"]+">这几个角色有什么不同/)
})

test('超限、失效图片及五分钟前的图片不会冒充本轮可见图，原图序号不因失败改变', async () => {
  const old = row(1, '乙', [png(88)])
  old.t -= 360_000
  const mixed = row(2, '甲', [png(1), { type: 'img', attrs: {} }, png(3), png(4), png(5)])
  const question = row(3, '甲', [], '哪张更像？')
  const result = await prompt([old, mixed, question], question, 3)
  assert.deepEqual(
    pictures(result),
    [png(1), png(3)].map((el) => el.attrs.url.slice(9)),
  )
  assert.match(labels(result), /共收到 5 张.*2 张/)
  assert.match(labels(result), /\[2\] 第 3 张图/)
  assert.doesNotMatch(labels(result), /群友乙/)
})

test('背景图由不同的人发送时只附最近两张，按群消息顺序标注发送者', async () => {
  const entries = ['甲', '乙', '丙'].map((uid, i) => row(i + 1, uid, [png(i)]))
  const question = row(4, '丁', [], '看看刚才的图')
  const result = await prompt([...entries, question], question)
  assert.deepEqual(
    pictures(result),
    entries.slice(1).map((x) => x.media[0].attrs.url.slice(9)),
  )
  assert.match(labels(result), /群友乙[\s\S]*群友丙/)
})

test('群聊按用户 ID 在第一条新消息显示好感度，背景及交错重复发言省略', async () => {
  const entries = ['甲', '甲', '乙', '甲'].map((uid, i) => ({
    ...row(i + 1, uid, [], '原文'),
    nick: '同名',
    affinity: uid === '甲' ? '60/友善' : 0,
    fed: i === 0,
  }))
  const { text } = await prompt(entries, entries.at(-1))
  const messages = [...text.matchAll(/<message\b([^>]*)>原文<\/message>/g)].map((m) => m[1])
  assert.equal(messages.length, 4)
  assert.doesNotMatch(messages[0], /affinity=/)
  assert.match(messages[1], /userId="甲".*affinity="60\/友善"/)
  assert.match(messages[2], /userId="乙".*affinity="0"/)
  assert.match(messages[3], /userId="甲"/)
  assert.doesNotMatch(messages[3], /affinity=/)
})
