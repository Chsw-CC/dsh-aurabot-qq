import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildFaceIndex,
  createFaces,
} from '../../../packages/adapters/qq/onebot-v11/src/face/index.ts'
import { splitSpeakable, speakableText } from '../../../src/chat/reply/format/speech.ts'
import { parseReply } from '../../../src/chat/reply/index.ts'
import { parseMessageEvent } from '../../../packages/adapters/qq/onebot-v11/src/message/parse.ts'
import { rulesText } from '../../../src/persona/personas.ts'
import { normalize } from '../../../src/core/config/index.ts'

test('黄脸新旧写法和单独气泡被移除，保留周围正文', () => {
  for (const tag of ['<face:捂脸>', '<face id="264"/>', '<face name="微笑"/>']) {
    for (const modelReply of [true, false]) {
      assert.deepEqual(parseReply('<message>好' + tag + '呀</message>', { modelReply }).items, [
        { kind: 'text', value: '好呀' },
      ])
      assert.equal(parseReply('<message>' + tag + '</message>', { modelReply }).items.length, 0)
    }
  }
})

test('网关目录：只认数字编号（emoji 分组不算），同名优先普通表情，别名也认', () => {
  const idx = buildFaceIndex({
    packs: [
      {
        pack_name: '超级表情',
        emojis: [
          { q_sid: '5', q_des: '/流泪', is_super: true },
          { q_sid: '319', q_des: '/比心', is_super: true },
        ],
      },
      {
        pack_name: '小黄脸表情',
        emojis: [
          { q_sid: '5', q_des: '/流泪' },
          { q_sid: '264', q_des: '/捂脸', emoji_name_alias: ['/捂脸笑'] },
        ],
      },
      { pack_name: 'emoji 表情', emojis: [{ q_sid: '😚', q_des: '/亲亲' }] },
    ],
  })
  assert.equal(idx.byName.get('流泪'), 5)
  assert.equal(idx.byName.get('比心'), 319, '只有超级表情的也能用')
  assert.equal(idx.byName.get('捂脸笑'), 264)
  assert.equal(idx.byName.has('亲亲'), false)
  assert.equal(idx.byId.get('264'), '捂脸')
})

test('对照表：先用内置常用的；拉到网关目录后合并；网关取不到也照常能用', async () => {
  const f = createFaces({
    bot: () => ({
      platform: 'qq',
      internal: async () => ({
        packs: [{ pack_name: 'x', emojis: [{ q_sid: '424', q_des: '/续标识' }] }],
      }),
    }),
  })
  assert.equal(f.idOf('捂脸'), 264)
  await f.refresh()
  assert.equal(f.idOf('/续标识'), 424)
  assert.equal(f.nameOf(424), '续标识')
  assert.equal(f.idOf('微笑'), 14, '内置的还在')
  const broken = createFaces({
    bot: () => ({
      platform: 'qq',
      internal: async () => {
        throw new Error('不支持')
      },
    }),
    log: { debug() {} },
  })
  await broken.refresh()
  assert.equal(broken.idOf('斜眼笑'), 178)
})

test('收到的系统表情按名字给她看，认不出才写 [表情]', () => {
  const e = {
    message_type: 'private',
    user_id: 1,
    message: [
      { type: 'text', data: { text: '笑死' } },
      { type: 'face', data: { id: '178' } },
      { type: 'face', data: { id: '99999' } },
    ],
  }
  const m = parseMessageEvent(e, '9', { faceName: (id) => ({ 178: '斜眼笑' })[id] })
  assert.match(m.text, /笑死\[斜眼笑\]\[表情\]/)
  assert.match(parseMessageEvent(e, '9').text, /\[表情\]\[表情\]/, '不给对照也不出错')
})

test('旧的黄脸开关不再生效，消息回应设置保留', () => {
  const cfg = normalize({ stickers: { faces: true, react: true } })
  assert.equal(Object.hasOwn(cfg.stickers, 'faces'), false)
  assert.equal(cfg.stickers.react, true)
  assert.doesNotMatch(rulesText('private', cfg), /<face\b/)
})
test('语音去掉黄脸标签，Unicode emoji 仍单独补发', () => {
  assert.deepEqual(splitSpeakable('<face:呲牙>晚安😁'), { spoken: '晚安', extras: '😁' })
  assert.deepEqual(splitSpeakable('晚安啦<face:捂脸></face>'), { spoken: '晚安啦', extras: '' })
  assert.deepEqual(splitSpeakable('晚安 👨‍👩‍👧 做个好梦'), { spoken: '晚安 做个好梦', extras: '👨‍👩‍👧' })
  assert.deepEqual(
    splitSpeakable('晚安🇨🇳'),
    { spoken: '晚安', extras: '🇨🇳' },
    '国旗是区域指示符，不在 Extended_Pictographic 里，不能留在要念的字里',
  )
  assert.deepEqual(
    splitSpeakable('第1️⃣名'),
    { spoken: '第名', extras: '1️⃣' },
    '键帽连前面的数字一起拆走',
  )
  assert.deepEqual(
    splitSpeakable('苏格兰🏴󠁧󠁢󠁳󠁣󠁴󠁿好'),
    { spoken: '苏格兰好', extras: '🏴󠁧󠁢󠁳󠁣󠁴󠁿' },
    '标签字符序列也要拆干净',
  )
  assert.deepEqual(
    splitSpeakable('你好 👋🏽'),
    { spoken: '你好', extras: '👋🏽' },
    '肤色修饰符不能留在要念的字里',
  )
  assert.deepEqual(splitSpeakable('😭<face:大哭>'), { spoken: '', extras: '😭' })
  assert.deepEqual(
    splitSpeakable('<sticker:委屈><poke>晚安'),
    { spoken: '晚安', extras: '' },
    '表情包/戳一戳没有单独补发的说法',
  )
  assert.deepEqual(
    splitSpeakable('好<face:这是一个特别特别长的表情名字>呀'),
    { spoken: '好呀', extras: '' },
    '长名字也不念',
  )
  assert.deepEqual(splitSpeakable('普通的话'), { spoken: '普通的话', extras: '' })
  assert.equal(speakableText('<face:呲牙>晚安😁'), '晚安', '老接口行为不变')
})

test('语音文本拆分：颜文字和连着堆的符号不念（TTS 会把它们拉成怪声）', () => {
  assert.deepEqual(
    splitSpeakable('那可不 有人给续着 我就谢天谢地了 (￣▽￣)'),
    { spoken: '那可不 有人给续着 我就谢天谢地了', extras: '' },
    '整个颜文字摘掉，前面的正经话一个字不少',
  )
  assert.deepEqual(
    splitSpeakable('等等……我还没说完'),
    { spoken: '等等 我还没说完', extras: '' },
    '中文省略号是两个符号连着，同样会拖长',
  )
  assert.deepEqual(
    splitSpeakable('（￣▽￣）'),
    { spoken: '', extras: '' },
    '一条语音只有颜文字，没得念，由调用方改发文字',
  )
  assert.deepEqual(
    splitSpeakable('好(´･ω･`)呀'),
    { spoken: '好 呀', extras: '' },
    '字母打头的颜文字也要拆散（ω 是希腊字母，单列了才有这个结果）',
  )
  assert.deepEqual(
    splitSpeakable('打游戏还是你自己动手 我连手都没有 (￣▽￣)'),
    { spoken: '打游戏还是你自己动手 我连手都没有', extras: '' },
    '句尾挂颜文字是最常见的形态，和事故那条同形',
  )

  assert.deepEqual(
    splitSpeakable('3.5 寸的盘'),
    { spoken: '3.5 寸的盘', extras: '' },
    '小数点是单个符号，留着',
  )
  assert.deepEqual(
    splitSpeakable('32G 现在一千二三 到一千五，三千那价'),
    { spoken: '32G 现在一千二三 到一千五，三千那价', extras: '' },
    '中文逗号句号都是单个，不动',
  )
  assert.deepEqual(
    splitSpeakable('Ciallo～吃饭啦'),
    { spoken: 'Ciallo～吃饭啦', extras: '' },
    '单个波浪号念得出来，留着',
  )
  assert.deepEqual(splitSpeakable('<face:捂脸>……'), { spoken: '', extras: '' }, '黄脸不补发')
  assert.equal(
    speakableText('等等……我还没说完'),
    '等等 我还没说完',
    'speakableText 是 splitSpeakable 的薄封装，清洗对它一样生效',
  )
})

test('语音文本拆分：括号里的动作描写整段不念（TTS 会把「鳍耳竖起来」念出来）', () => {
  assert.deepEqual(
    splitSpeakable('（鳍耳竖起来）好啦好啦，我这就去'),
    { spoken: '好啦好啦，我这就去', extras: '' },
    '括号动作摘掉，正文一个字不少',
  )
  assert.deepEqual(
    splitSpeakable('晚安😁（尾巴啪地拍了下地面）'),
    { spoken: '晚安', extras: '😁' },
    '括号里的动作和括号外的 emoji 各归各的',
  )
  assert.deepEqual(
    splitSpeakable('(๑•̀ㅂ•́)و✧冲了'),
    { spoken: '冲了', extras: '' },
    '括号摘掉后剩下的颜文字尾巴也擦干净',
  )
  assert.deepEqual(splitSpeakable('（笑）好'), { spoken: '好', extras: '' })
  assert.deepEqual(
    splitSpeakable('（未闭合括号 好'),
    { spoken: '未闭合括号 好', extras: '' },
    '没有右括号时不整段摘，只擦括号符号，别吞正文',
  )
  assert.deepEqual(
    splitSpeakable('这是 3.5 秒的音频'),
    { spoken: '这是 3.5 秒的音频', extras: '' },
    '没有括号时一个字不动',
  )
  assert.deepEqual(
    splitSpeakable('（' + '很长的说明'.repeat(10) + '）好'),
    { spoken: '很长的说明'.repeat(10) + ' 好', extras: '' },
    '超过 40 字的括号不整段摘，只擦括号符号（防止误伤正文）',
  )
})

test('语音文本拆分：Breeze 音频标签保持原样（句首 / 连续标签边界不能被符号清洗吃掉）', () => {
  assert.deepEqual(
    splitSpeakable('[咯咯笑]你好'),
    { spoken: '[咯咯笑]你好', extras: '' },
    '句首标签完整保留',
  )
  assert.deepEqual(
    splitSpeakable('[咯咯笑]，你好'),
    { spoken: '[咯咯笑]，你好', extras: '' },
    '句首标签后面的逗号不能吃掉右括号',
  )
  assert.deepEqual(
    splitSpeakable('[叹气]！今天好累'),
    { spoken: '[叹气]！今天好累', extras: '' },
    '句首标签后面的感叹号同理',
  )
  assert.deepEqual(
    splitSpeakable('你好[咯咯笑]。'),
    { spoken: '你好[咯咯笑]。', extras: '' },
    '句尾标签的方括号不能被擦掉',
  )
  assert.deepEqual(
    splitSpeakable('[咯咯笑][叹气]你好'),
    { spoken: '[咯咯笑][叹气]你好', extras: '' },
    '两个连续标签不能合并成 [咯咯笑 叹气]',
  )
  assert.deepEqual(
    splitSpeakable('[笑][偷笑][咯咯笑]你好呀'),
    { spoken: '[笑][偷笑][咯咯笑]你好呀', extras: '' },
    '三个连续标签逐个保留',
  )
  assert.deepEqual(
    splitSpeakable('（鳍耳竖起来）[咯咯笑]好啦'),
    { spoken: '[咯咯笑]好啦', extras: '' },
    '括号动作照常摘，音频标签不受影响',
  )
  assert.deepEqual(
    splitSpeakable('[笑]'),
    { spoken: '[笑]', extras: '' },
    '只有音频标签的语音也要能念',
  )
})

test('#6 语音不念 QQ 号和尖括号标签：@ 挪到单独发的文字里，长串号码不念', () => {
  assert.deepEqual(splitSpeakable('好呀 <at:1234567890> 来了'), {
    spoken: '好呀 来了',
    extras: '<at:1234567890>',
  })
  assert.equal(splitSpeakable('那个人叫 1234567890 你认识吗').spoken.includes('1234567890'), false)
  assert.equal(splitSpeakable('<reply:3>好的</poke>').spoken, '好的')
  assert.equal(splitSpeakable('今年 2026 年，价格 199 块').spoken, '今年 2026 年，价格 199 块')
  assert.equal(splitSpeakable('[咯咯笑][叹气]你好').spoken, '[咯咯笑][叹气]你好')
})
