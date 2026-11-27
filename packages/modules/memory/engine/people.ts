import { ownerId } from '../../../../src/core/config/owners.ts'
import { isGroupRoom } from '../../../../src/core/bot/room.ts'

export function createPeople(deps: Record<string, any>) {
  const { load, save, remembers, canProfile, rememberedKey, profileKey, list, getConfig } = deps
  // ---------- 相处经验：按人（私聊按 QQ 号，群按群）归类的、概括性的「怎么和 TA 相处」，越聊越懂 ----------
  const personKey = (chat) => (chat.kind === 'group' ? (isGroupRoom(chat.chatId) ? chat.chatId : '') : chat.userId ? `qq:${chat.userId}` : '')
  function insightsOf(key, state = load()) {
    return rememberedKey(key) ? (state.insights || {})[key] || [] : []
  }
  function setInsights(key, list, name?) {
    if (!profileKey(key)) return false
    const s = load()
    s.insights = s.insights || {}
    s.insightNames = s.insightNames || {}
    s.insights[key] = list.slice(0, 8)
    if (name) s.insightNames[key] = name
    s.rev = (s.rev || 0) + 1
    save(s)
    return true
  }
  // ---------- 说话方式：聊久了潜移默化学到的（对方的说话习惯 + 她自己慢慢养成的说法） ----------
  function styleOf(key, state = load()) {
    return rememberedKey(key) ? (state.styles || {})[key] || [] : []
  }
  function setStyle(key, list) {
    if (!profileKey(key)) return false
    const s = load()
    s.styles = s.styles || {}
    s.styles[key] = list.map((t) => String(t).trim().slice(0, 40)).filter(Boolean).slice(0, key === 'self' ? 6 : 5)
    s.rev = (s.rev || 0) + 1
    save(s)
    return true
  }
  // ---------- 人物小档案：每个人一小段印象（是谁、什么关系、喜好、近况），聊天时常驻 ----------
  function profileOf(qq, state = load()) {
    if (!remembers(qq, state)) return null
    const old = (state.profiles || {})[String(qq)] || null
    // 待重写时仍把旧档案给面板看，避免重写失败把整张小档案变成空白（#107）。
    if ((state.dirtyProfiles || {})[String(qq)]) return old ? { ...old, stale: true } : null
    return old
  }
  function setProfile(qq, text, name = '') {
    if (!canProfile(qq)) return false
    const s = load()
    s.profiles = s.profiles || {}
    const t = String(text || '').trim().slice(0, 200)
    if (t) s.profiles[String(qq)] = { ...(s.profiles[String(qq)] || {}), text: t, name: name || s.profiles[String(qq)]?.name || '', at: Date.now() }
    else if (s.profiles[String(qq)]) s.profiles[String(qq)] = { ...s.profiles[String(qq)], text: '' }
    if (s.dirtyProfiles) delete s.dirtyProfiles[String(qq)]
    s.rev = (s.rev || 0) + 1
    save(s)
  }
  function personTags(qq, state = load()) {
    const tags = (state.profiles || {})[String(qq)]?.tags
    const owner = String(qq) === String(ownerId(getConfig()) || '')
    return Array.isArray(tags) ? tags.filter((tag) => typeof tag === 'string' && !(owner && tag === '讨厌')) : []
  }
  function dislikes(qq) { return personTags(qq).includes('讨厌') }
  return { personKey, insightsOf, setInsights, styleOf, setStyle, profileOf, setProfile, personTags, dislikes }
}
