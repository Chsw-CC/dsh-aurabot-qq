import { Schema } from '@aurabot/plugin-api'

// 查天气：群里有人问天气就查了告诉他；主人 /天气 城市；她自己也能用 weather_now 工具。
// 数据来自 https://wttr.in/<城市>?format=3（纯文本，一行）。

const CACHE_MS = 10 * 60 * 1000

// 「北京天气怎么样」「上海今天天气如何」「明天杭州天气」「天气 广州」
const ASK_RE = /^(?:请问|问下|问一下)?\s*(?:(?:今天|现在|明天)\s*)?([一-龥A-Za-z·\s]{1,20}?)\s*(?:今天|现在|明天)?\s*(?:的)?天气(?:怎么样|如何|咋样|好吗|好不好)?[?？。!！~～]*$/
const ASK_RE2 = /^天气\s+(.{1,20})$/

export const name = '查天气'
export const Config = Schema.object({ city: Schema.string().default('北京'), groupAuto: Schema.boolean().default(true), timeoutSec: Schema.number().min(2).max(30).default(8) })
export function apply(api, config) {
  const cache = new Map() // city -> { at, text }

  const defaultCity = () => String(config.city || '').trim() || '北京'

  async function query(city) {
    city = String(city || '').trim() || defaultCity()
    const key = city.toLowerCase()
    const hit = cache.get(key)
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.text

    const timeoutMs = Math.max(2, Number(config.timeoutSec) || 8) * 1000
    const url = `https://wttr.in/${encodeURIComponent(city)}?format=3`
    const res = await fetch(url, {
      headers: { 'User-Agent': 'curl/8.0', 'Accept-Language': 'zh-CN' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    const text = (await res.text()).trim()
    if (!res.ok || !text || /unknown location|<html/i.test(text)) {
      throw new Error(`查不到「${city}」的天气（HTTP ${res.status}）`)
    }
    cache.set(key, { at: Date.now(), text })
    return text
  }

  // 1) 群里有人问某个城市的天气 → 直接查了告诉他
  api.middleware(async (msg, next) => {
    if (msg.isDirect) return next()
    if (!config.groupAuto) return next()
    const t = (msg.content || '').trim()
    const m = t.match(ASK_RE2) || t.match(ASK_RE)
    if (!m) return next()
    let city = (m[1] || '').trim()
    // 「今天天气怎么样」这种没说城市的：用默认城市
    if (!city || /^(今天|现在|明天|这边|这里|外面)$/.test(city)) city = defaultCity()
    try {
      const w = await query(city)
      api.logger.info('群里查天气', msg.chatId, city, w)
      await msg.send(`${msg.nickname ? msg.nickname + '，' : ''}帮你查了：${w}`)
    } catch (e) {
      api.logger.warn('查天气失败', city, e?.message || e)
      await msg.send(`呜，${city}的天气没查到……`)
    }
    return true
  })

  // 2) 主人在 QQ 里发 /天气 城市
  api.command('天气 [city:text]').alias('weather').alias('tq').description('查询城市天气').action(async ({ session }, city) => {
    let reply
    try {
      reply = await query(city)
    } catch (error) {
      reply = `没查到：${error?.message || error}`
    }
    return session.send(reply)
  })

  // 3) 给她一个工具，让她自己决定什么时候查
  api.tool(({ chat }) => {
    if (chat.kind === 'system') return []
    return api.defineTool({
      name: 'weather_now',
      description: '查某个城市现在的天气（实时，一行文字）。有人问天气、或者聊到出门 / 穿衣 / 下雨时用。不填城市就查主人设置的默认城市。',
      properties: { city: { type: 'string', description: '城市名，比如 北京、上海、Tokyo；不知道就留空' } },
      required: [],
      execute: async ({ city } = {}) => {
        try {
          const w = await query(city)
          return { ok: true, message: w }
        } catch (e) {
          return { ok: false, message: e?.message || String(e) }
        }
      },
    })
  }, ['weather_now'])

  api.rule(() => `你会查天气：别人问天气、或者聊到出门穿衣下雨时，用 weather_now 工具查（不填城市就是默认城市 ${defaultCity()}），用自己的话告诉对方。`)

  return { query, defaultCity }
}
