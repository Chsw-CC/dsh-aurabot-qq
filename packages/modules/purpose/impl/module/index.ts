import { ownerRoom, personRoom, ownerId as configOwner } from '../../../../../src/core/config/owners.ts'
import { roomOf } from '../../../../../src/core/bot/room.ts'
import type { OwnerChannel } from '../../owners.ts'
import { dataDir, readJson, writeJson } from '../../../../../src/core/store/index.ts'
import { isSessionBackoff } from '../../../../../src/chat/session-backoff.ts'
import { followUpHint } from '../../../../../src/chat/memory-text.ts'
import { selfName, selfNames, personaDataDir, personaNow } from '../../../../../src/persona/personas.ts'
import {
  DEFAULT_PURPOSE_CONFIG, PURPOSE_NEEDS, NEED_LABELS,
  normalizePurposeConfig, createPurposeState, normalizePurposeState,
  ensurePurposeDay, ensurePurposeSchedule, planNextFire, evaluatePurposeTick,
  markPurposeDelivered, markPurposeSkip, applyPurposeOutcome,
  collectMaterials, analyzePersona, deriveDrives, formGoalHypotheses, applyPersonaOverrides,
  inQuietHours,
  minePurposeSeeds, selectPurpose, buildPurposePrompt, parsePurposeMemo, emotionProfile,
  summarizePurposeState, recordOwnerReplyHours, formatMaterialLine,
} from '../engine/index.ts'
import { normalizeEmotions, resolveEmotion } from '../../../../../src/persona/emotions.ts'

/** 迁移期选项对象：属性名固定，值按调用方传。 */
type PurposeConfigOptions = Partial<Record<'speakUp' | 'ext' | 'enabled' | 'owners' | 'ownerName', any>>
/** 迁移期选项对象：属性名固定，值按调用方传。 */
type RunOnceOptions = Partial<Record<'reason' | 'config' | 'state' | 'force' | 'friend', any>>
/** 迁移期选项对象：属性名固定，值按调用方传。 */
type BrokerReviewOptions = Partial<Record<'to' | 'text' | 'moduleId' | 'itemId', any>>

import { MINUTE, MOOD_PREFIX, SILENCE, clip, clampInt, purposeConfig, cleanReply } from './config.ts'
export { purposeConfig, cleanReply } from './config.ts'
import { createReminders } from './reminders.ts'

import { createNudge } from './nudge.ts'
import { createBroker } from './broker.ts'
export function createPurpose({ getConfig, setConfig, hub, log, isMuted, mood, memory, personaText, pet: petOf, use, primaryIdentity = undefined as (() => unknown) | undefined, channel = undefined as OwnerChannel | undefined }) {
  const moodOf = () => { try { return mood?.() || null } catch { return null } }
  // 心情项：用户配的情绪表（心情页可增删改名）。引擎只读，不自己存一份。
  const emotionItems = () => normalizeEmotions(getConfig().mood?.emotions)
  const memoryOf = () => { try { return memory?.() || null } catch { return null } }
  // 下面的 friend 是主动搭话白名单里的 QQ 号，不传就是主人。朋友各有各的状态，素材只看和这个人的私聊、关于这个人的记忆。
  const ownerId = cfg => channel?.target.id || configOwner(cfg)
  const chatIdOf = (cfg, friend?) => channel?.namespace || (friend ? personRoom(cfg, friend) : ownerRoom(cfg))
  const lastPrivateAt = (cfg, friend) => channel ? (channel.recent().at(-1)?.at || 0) : friend ? hub.lastPrivateAt(friend) : Math.max(hub.lastOwnerChatAt, hub.lastBotToOwner.at)
  // 内驱力、目标、惦记的事是她自己的，跟着人格走（根目录人格还是老位置，见 personas.js）。
  // 人格卡片段做的目标依据也就只留在原人格的状态里，不会被换上的人格读到。出站额度在 outbound-policy，仍共用。
  const purposeDir = (...parts) => personaDataDir(getConfig(), personaNow(getConfig()), 'purpose', ...(channel ? ['rooms', channel.namespace] : []), ...parts)
  const stateFile = (friend?) => purposeDir(...(friend ? ['friends', `${friend}.json`] : ['purpose-state.json']))
  const nudgeFile = () => purposeDir('nudge.json')

  const { addReminder, closeReminder, reminderList, tickReminders } = createReminders({ getConfig, log, hub, purposeDir, channel, primaryIdentity, clean: raw => cleanReply(raw, {}, getConfig()) })

  // ---------- 状态 ----------
  // 【一次性迁移】2026-11-17 之前心情向量存在目的引擎的状态文件里（moods/moodsAt）；
  // 之后归心情模块所有（persona-data/<人格>/mood.json 的 emotions/emotionsAt）。
  // 这里在第一次读到带旧向量、且目的状态还没打迁移标记的存档时，把它并进心情模块，
  // 然后清空自己这份并打标记——不清空的话下次启动会再并一次，把刚衰减下来的向量又抬回去。
  // 只在主状态（friend===''）做：朋友的引擎状态不承载心情。
  function migrateLegacyMoods(state, friend = '') {
    if (friend) return false
    if (state.moodsMigratedAt) return false
    const legacy = state.moods && typeof state.moods === 'object' ? state.moods : null
    const hasLegacy = legacy && Object.values(legacy).some((v) => Number(v) > 0)
    if (hasLegacy) {
      const m = moodOf()
      if (typeof m?.importEmotions === 'function') {
        try {
          m.importEmotions(legacy, { at: Number(state.moodsAt) || 0 })
          log.info?.('目的：旧的心情向量已迁移到心情模块')
        } catch (error) {
          log.warn?.('目的：心情向量迁移失败（不影响运行）：', error?.message)
          return false // 迁移没成功就不打标记，下次再试
        }
      }
    }
    state.moods = {}
    state.moodsAt = 0
    state.moodsMigratedAt = Date.now()
    return true
  }

  function loadState(config, now = Date.now(), friend = '') {
    const raw = readJson(stateFile(friend), null)
    const state = normalizePurposeState(raw, now)
    if (!raw && !friend && !channel) {
      // 旧 speakup.json 只读迁移当日次数，之后弃用
      const legacy = readJson(dataDir('speakup.json'), null)
      const legacyCount = Number(legacy?.count) || 0
      if (legacy?.day === new Date(now).toDateString() && legacyCount > 0) state.countToday = legacyCount
    }
    if (state.lastOutcome === 'pending') { // 重启不补发：上次在途改判 interrupted，归零重排
      state.lastOutcome = 'interrupted'
      state.nextFireAt = 0
    }
    ensurePurposeDay(state, now)
    ensurePurposeSchedule(state, { now, config })
    // 迁移必须在 normalize 之后：normalize 只把旧向量原样读回来，不解释它的语义。
    const migrated = !channel && migrateLegacyMoods(state, friend)
    if (migrated) writeJson(stateFile(friend), state) // 立刻落盘，避免每次 load 都重跑迁移
    return state
  }
  const saveState = (state, friend = '') => writeJson(stateFile(friend), state)

  // ---------- 素材（记忆 importance 0~1 → 引擎 0~100） ----------
  function memoryRecords(friend = '') {
    if (channel) return channel.facts().map(fact => ({
      id: fact.id, text: fact.text, importance: 65, lastSeenAt: fact.changed, createdAt: fact.changed,
    }))
    try {
      const items = memoryOf()?.list?.('') || []
      return items
        .filter((m) => m && !m.invalidAt && !m.followUp && m.text && !['hearsay', 'guess'].includes(m.status) && (!friend || (m.scope !== 'group' && String(m.about) === friend)))
        .map((m) => ({
          id: m.id,
          title: '',
          text: String(m.text),
          importance: Math.round((Number(m.importance) || 0) * 100),
          emotional: 0, // aurabot 记忆没有情绪分字段，留 0
          lastSeenAt: m.lastHit || m.at,
          createdAt: m.at,
          pinned: false, anchor: false, isInitial: false,
        }))
    } catch {
      return []
    }
  }

  // 聊天流水（hub.logOf）→ 引擎的 conversations 结构：只看主人私聊 + 最近群；朋友只看 TA 自己的私聊
  function conversations(cfg, now = Date.now(), friend = '') {
    const ownerKey = chatIdOf(cfg, friend)
    if (channel) return [{
      key: ownerKey, type: 'private', platform: channel.target.platform,
      recentMessages: channel.recent().map(row => ({ text: row.text, time: row.at,
        isSelf: row.role === 'assistant', isOwner: row.role === 'user', sender: row.speaker })),
    }]
    const per = new Map()
    const pick = (chatId) => {
      let c = per.get(chatId)
      if (!c) { c = { key: chatId, type: chatId === ownerKey ? 'private' : 'group', platform: roomOf(chatId)?.platform ?? '', recentMessages: [], activeTopics: [], pendingThoughts: [] }; per.set(chatId, c) }
      return c
    }
    try {
      const days = hub.chatLogDays?.() || []
      for (const day of days.slice(-2)) {
        for (const e of hub.chatLogOf?.(day) || []) {
          if (!e?.chatId || e.forgottenAt) continue
          if (e.chatId !== ownerKey && (friend || !String(e.chatId).startsWith('group:'))) continue
          pick(e.chatId).recentMessages.push({
            text: String(e.text || ''),
            time: Number(e.t) || 0,
            isSelf: e.who === 'bot',
            isOwner: e.chatId === ownerKey && e.who !== 'bot',
            sender: e.who === 'bot' ? selfName(cfg) : String(e.uid || '群友'),
          })
        }
      }
    } catch {}
    // 只保留窗口内有内容的会话
    const windowStart = now - 72 * 60 * MINUTE
    return [...per.values()].filter((c) => c.recentMessages.some((m) => m.time >= windowStart))
  }

  const personaOf = (cfg) => {
    try { return analyzePersona(personaText?.() || '') } catch { return analyzePersona('') }
  }

  // ---------- 素材打分（可选：面板下拉配了「打分模型」才启用） ----------
  // 一次后台回合把整批素材交给模型定 need 与情绪，替换关键词法的粗判。
  // 没配模型、回合出错或回包解析不出，都静默回退关键词亲和（enrichMaterial 已算好），零额外成本。
  async function scoreMaterials(config, materials, now = Date.now()) {
    const sel = config.scoringModel
    if (channel || !sel || !Array.isArray(materials) || !materials.length) return materials
    const list = materials.slice(0, 28)
    const lines = list.map((m, i) => `${i + 1}. ${formatMaterialLine(m, now)}`)
    // 情绪候选按「用户配的心情项」给——删掉的项不该再让模型产出（也给不出标签）。
    const emotionItemsList = emotionItems()
    const prompt = [
      `下面是 AI 伙伴「${selfName(getConfig())}」最近看到/经历的事情列表（已脱敏）。给每一条判断：`,
      `① 它最指向哪种内心需要（只能是：${PURPOSE_NEEDS.join('/')}）；`,
      `② 它让${selfName(getConfig())}产生什么情绪（只能是：${emotionItemsList.map((e) => e.key).join('/')}）。`,
      '只输出一个 JSON 数组，不要解释：[{"i":1,"need":"play","emotion":"curious"}, …]，i 对应条目序号。',
      '',
      ...lines,
    ].join('\n')
    try {
      const raw = await hub.runSystemTurn('purpose-score', 'QQ · 素材打分', prompt, {
        timeoutMs: 90000, noTools: true, key: 'score', model: sel,
      })
      const arr = parseScoreReply(raw)
      let hit = 0
      for (const item of Array.isArray(arr) ? arr : []) {
        const m = list[(Number(item?.i) || 1) - 1]
        if (!m || !PURPOSE_NEEDS.includes(item?.need)) continue
        hit += 1
        m.needAffinity = Object.fromEntries(PURPOSE_NEEDS.map((n) => [n, n === item.need ? 1 : 0]))
        // 模型可能仍吐出已删除的键（旧提示词缓存/自由发挥）：按画像映射到最接近的一项
        const emotion = emotionItemsList.some((e) => e.key === item?.emotion) ? item.emotion : resolveEmotion(emotionItemsList, item?.emotion)
        if (emotion) {
          m.scoredEmotion = emotion
          // 情绪画像回写 cues：后续 appraiseMaterial 直接吃模型判的情绪强弱。
          const p = emotionProfile(emotion, emotionItemsList)
          m.cues = { positive: p.valence > 0.1, negative: p.valence < -0.1, arousal: p.arousal }
        }
      }
      log.info?.(`目的：素材打分完成（模型 ${sel.provider}/${sel.model}，命中 ${hit}/${list.length}）`)
    } catch (error) {
      log.warn?.('目的：素材打分失败，回退关键词法：', error?.message)
    }
    return materials
  }

  // 回包清洗：剥掉代码围栏与前后杂文，取第一个 JSON 数组；解析不出返回 null。
  function parseScoreReply(raw) {
    const s = String(raw ?? '').replace(/```(?:json)?/gi, '')
    const start = s.indexOf('[')
    const end = s.lastIndexOf(']')
    if (start < 0 || end <= start) return null
    try { return JSON.parse(s.slice(start, end + 1)) } catch { return null }
  }

  function rssEntries(friend = '') {
    if (friend || channel) return [] // 朋友的线不喂全站浏览素材：那是主人自己的阅读兴趣
    try {
      const mod = typeof use === 'function' ? use('rss-reader') : null
      const list = typeof mod?.materials === 'function' ? mod.materials() : null
      if (!Array.isArray(list)) return []
      return list.slice(0, 10).map((m) => ({
        id: String(m?.id || ''),
        type: 'video',
        title: clip(String(m?.title || ''), 90),
        text: clip(String(m?.text || ''), 200),
        url: String(m?.url || ''),
        at: Number(m?.at) || Date.now(),
      }))
    } catch {
      return []
    }
  }

  async function prepare(cfg, config, state, now = Date.now(), friend = '') {
    const followUp = channel ? null : memoryOf()?.dueFollowUp?.(friend || ownerId(cfg), now) || null
    const materials = collectMaterials({
      now, config,
      ownerUin: friend || ownerId(cfg),
      roleName: selfName(cfg),
      roleAliases: selfNames(cfg),
      ownerKey: chatIdOf(cfg, friend),
      conversations: conversations(cfg, now, friend),
      biliEntries: rssEntries(friend), // 浏览型模块的素材口（rss-reader「自主上网」等）；空数组=与从前一致
      memoryRecords: memoryRecords(friend),
      followUpRecords: followUp ? [followUp] : [],
    })
    await scoreMaterials(config, materials.items, now)
    const persona = friend ? null : personaOf(cfg)
    const lastMasterAt = lastPrivateAt(cfg, friend)
    const { drives } = deriveDrives({
      drives: state.drives, drivesAt: state.drivesAt,
      materials: materials.items, now, lastMasterAt, personaBias: persona?.bias,
      needFeedback: state.needFeedback, halfLifeHours: config.driveHalfLifeHours,
      connectFloor: persona?.overrides?.connectFloor,
    })
    const { goals, observations, needFeedback } = formGoalHypotheses({
      materials: materials.items.filter((m) => m.kind !== 'memory-follow-up'), goals: state.goals, observations: state.observations,
      drives, now, lastMasterAt, config, roleName: selfName(cfg), persona,
    })
    const seeds = minePurposeSeeds({
      materials: materials.items, now, roleName: selfName(cfg), config,
      drives, history: state.history, lastMasterAt,
    })
    return { materials, persona, lastMasterAt, drives, goals, observations, seeds, needFeedback, followUp }
  }

  const friendName = (friend) => {
    try { return memoryOf()?.profiles?.().find((p) => p.qq === friend)?.name || '这位朋友' } catch { return '这位朋友' }
  }

  function promptFor(cfg, config, selected, ctx, state, now = Date.now(), friend = '') {
    const name = friend ? friendName(friend) : cfg.ownerName || '主人'
    const prompt = buildPurposePrompt({
      now, config, mode: 'auto', // 模型直接输出那句话（Aurabot 没有 QQ 发送工具）
      ownerUin: friend || ownerId(cfg),
      ownerName: name,
      contextBlocks: [],
      materials: ctx.materials.items,
      candidates: ctx.candidates,
      selected,
      pending: state.pending,
      history: state.history,
      stats: ctx.materials.stats,
      drives: ctx.drives,
      emotions: emotionItems(),
    }) + `\n6) 这一轮不能用任何工具：直接输出你要发的那句话即可（会自动转发给${name}）。不想说就整段只输出 ${SILENCE}。`
    const body = friend ? prompt.replaceAll('主人', name) : prompt // 朋友不是她的主人
    return [`你是「${selfName(cfg)}」。`, body, selected?.kind === 'memory-follow-up' ? followUpHint(ctx.followUp) : ''].filter(Boolean).join('\n')
  }

  // ---------- 载体分发（互斥铁律：一轮只发一处，永不双发） ----------
  // 配置真相：cfg.ext.purpose.carrier / petFallbackToQQ（host.js /panel/purpose/config 聚合写入）。
  // carrier=pet 只有在装了并开启「桌宠」模块后才会真正走气泡；桌宠模块是独立的 PR/模块，
  // 没装时 petOf() 为 null，一律按离线回落处理（默认回 QQ，行为与从前一致）。
  function carrierSettings() {
    const ext = (getConfig().ext && getConfig().ext.purpose) || {}
    return { carrier: ext.carrier === 'pet' ? 'pet' : 'qq', petFallbackToQQ: ext.petFallbackToQQ !== false }
  }
  function syncPetCarrierMirror(su) {
    if (su.carrier !== 'pet' || typeof setConfig !== 'function') return
    try {
      const cfg = getConfig()
      const cur = (cfg.ext && cfg.ext.pet) || {}
      if (cur.carrier === su.carrier && (cur.petFallbackToQQ !== false) === su.petFallbackToQQ) return
      setConfig({ ...cfg, ext: { ...(cfg.ext || {}), pet: { ...cur, carrier: su.carrier, petFallbackToQQ: su.petFallbackToQQ } } })
    } catch {}
  }
  /**
   * carrier=pet 时的投递决策。返回 'sent'（已投递）| 'qq'（调用方投递）| 'silent'（不发）| 'failed'（结果不确定，不重发）。
   * 在线才调 pet.dispatch（避免它内部回落路径绕过 own/userText 心情链路）；离线由 purpose 自己决定回落或静默；
   * dispatch 返回非 ok（如专注模式 focus：不发也不回落）按契约映射，绝不在一个回合里两头都发。
   */
  async function deliverByCarrier(text, purposeLabel, emotion = '', emotionProfile = null) {
    const su = carrierSettings()
    if (su.carrier !== 'pet') return 'qq' // carrier=qq（默认）：行为与从前完全一致
    const pet = typeof petOf === 'function' ? petOf() : null
    let online = false
    try { online = Boolean(pet?.online?.()?.online) } catch {}
    if (online && typeof pet.dispatch === 'function') {
      syncPetCarrierMirror(su)
      let r = null
      try {
        // emotion/emotionProfile：桌宠气泡按情绪画像上辉光（冷暖随 valence、强弱随 arousal）
        r = await pet.dispatch({ text, purpose: String(purposeLabel || '').slice(0, 40), emotion, emotionProfile })
      } catch (error) {
        // dispatch 可能已经发出后才抛错；结果不确定时不能再发一次。
        log.warn?.('目的：桌宠气泡投递出错，结果不确定，不再重发：', error?.message)
        return 'failed'
      }
      if (r && r.ok && r.via !== 'qq') hub.noteSaid?.(chatIdOf(getConfig()), text) // 气泡没法回，主人在 QQ 接话时她得知道说过什么
      if (r && r.ok) return 'sent' // dispatch 内部竞态回落 QQ 时也已发出，调用方不能再发
      if (r && r.reason === 'focus') return 'silent' // 专注模式开着：不发也不回落
      if (r && r.reason === 'pet-offline') return su.petFallbackToQQ ? 'qq' : 'silent' // 已确认尚未投递
      log.warn?.('目的：桌宠投递未确认成功，不再重发')
      return 'failed'
    }
    // pet 离线 / 模块没在跑：按回落开关决定 purpose 自己走 QQ（带 own/userText，保住心情与流水链路）或静默
    return su.petFallbackToQQ ? 'qq' : 'silent'
  }

  // ---------- 生成 + 投递 + 回执（hub.deliver 内部吞错，成功判定看返回值） ----------
  async function runOnce({ reason = '定时', config, state, force = false, friend = '' } : RunOnceOptions = {}) {
    if (channel && !channel.available()) return { outcome: 'unavailable' }
    if (channel?.busy()) return { outcome: 'skipped-busy' }
    const cooldown = !channel && hub.systemSessionCooldown?.('purpose', { key: friend })
    if (cooldown) return { outcome: 'skipped-cooldown', retryAt: cooldown.retryAt }
    // 迁进私聊会话之后（#446），会话故障的退避是记在 `private:<QQ>` 上的，不是 `system:purpose`。
    // 这里必须先查它：否则第一次挂载失败之后每个 tick 都会重新 prepare、重算驱动力/目标并落盘，
    // 把状态文件改得面目全非（实测会把 drives 一路推高），而实际一条消息都发不出去。
    const cfg = getConfig()
    const roomCooldown = friend || channel ? null : hub.chatCooldown?.(chatIdOf(cfg))
    if (roomCooldown) return { outcome: 'skipped-cooldown', retryAt: roomCooldown.retryAt }
    const primary = primaryIdentity?.()
    const now = Date.now()
    ensurePurposeDay(state, now)
    const ctx = await prepare(cfg, config, state, now, friend)
    state.drives = ctx.drives
    state.drivesAt = now
    state.goals = ctx.goals
    state.observations = ctx.observations
    // 行为学习账本：回复时段直方图 + 需要维度正反馈率（都在真回合里落盘；preview 不走这里）。
    recordOwnerReplyHours(state, ctx.materials.items, now)
    mergeNeedFeedback(state, ctx.needFeedback)

    // 朋友没聊过就别凭人设硬找：没有素材时她只能瞎编由头
    const hasEnough = Boolean(ctx.followUp) || (friend
      ? ctx.materials.items.length >= Math.max(1, config.minMaterials)
      : ctx.materials.items.length >= config.minMaterials || state.pending.length > 0 || ctx.persona.hasText)
    if (!hasEnough) {
      markPurposeSkip(state, { now, reason: 'materials', nextFireAt: planNextFire({ now, config, lastRunAt: state.lastRunAt, countToday: state.countToday, replyHours: state.replyHours, replyWeekday: state.replyWeekday }) })
      saveState(state, friend)
      log.info?.(`目的（${reason}）：素材太少，改约下一次`)
      return { outcome: 'skipped-materials' }
    }

    const picked = selectPurpose({
      seeds: ctx.seeds, goals: ctx.goals, pending: state.pending, history: state.history,
      config, drives: ctx.drives, now, lastMasterAt: ctx.lastMasterAt, emotions: emotionItems(),
    })
    state.lastMaterialCount = ctx.materials.items.length
    state.lastCandidateCount = picked.candidates.length
    if (!picked.purpose) {
      markPurposeSkip(state, { now, reason: 'no-candidate', nextFireAt: planNextFire({ now, config, lastRunAt: state.lastRunAt, countToday: state.countToday, replyHours: state.replyHours, replyWeekday: state.replyWeekday }) })
      saveState(state, friend)
      log.info?.(`目的（${reason}）：这轮没选出目的，改约下一次`)
      return { outcome: 'skipped-no-candidate' }
    }

    const prompt = promptFor(cfg, config, picked.purpose, { ...ctx, candidates: picked.candidates }, state, now, friend)
    // 投递即占今日次数（模型回合已经花钱了）；引擎随后按真结局结算
    const beforeAttempt = { ...state }
    markPurposeDelivered(state, { now, planned: picked.purpose })
    saveState(state, friend)

    let raw = ''
    let genError = null
    const su = carrierSettings()
    const petOnline = !channel && su.carrier === 'pet' && Boolean(petOf?.()?.online?.()?.online)
    const inChat = !channel && (friend || su.carrier !== 'pet' || (!petOnline && su.petFallbackToQQ)) &&
      typeof hub.runTurnInChat === 'function'
    try {
      log.info?.(`目的（${reason}）：${picked.purpose.text}`)
      if (channel) {
        raw = await channel.generate(prompt)
      } else if (inChat) {
        // 在这一轮真正的私聊会话里生成：她看到的上下文就是这段聊天本身，
        // DSH 注入的 elapsed 也就天然是这段私聊的真实静默时长（#446 的核心）。
        // suppressDelivery：原文末尾带「内部备忘」（【目的】/【状态】/【待续】），
        // 直接让 hub 投递会把备忘泄到 QQ 里；所以拿回原文，照旧过 cleanReply 再由下面选载体投递。
        const r = await hub.runTurnInChat(chatIdOf(cfg, friend), prompt, {
          // userText 只喂检索/存档，别把这一大段提示词当成用户消息记进她的对话档案。
          noTools: true, timeoutMs: 180000, kind: 'purpose', suppressDelivery: true, userText: MOOD_PREFIX,
        })
        if (r && r.ok === false && r.reason === 'busy') {
          // 主人正在说话：不插队，也不占次数（与追问让位同一口径）
          Object.assign(state, beforeAttempt)
          saveState(state, friend)
          log.info?.(`目的（${reason}）：主人在说话，这一轮让位`)
          return { outcome: 'skipped-busy' }
        }
        if (r && r.ok === false) throw Object.assign(new Error(r.error || '在私聊里生成失败'), { code: 'IN_CHAT_FAILED' })
        raw = String(r?.raw || '')
      } else {
        raw = await hub.runSystemTurn('purpose', 'QQ · 主动搭话（目的回合）', prompt, { timeoutMs: 180000, noTools: true, key: friend })
      }
    } catch (error) {
      if (isSessionBackoff(error)) {
        // 查询与真正调用之间也可能进入冷却；这一轮没启动，不占次数或失败账。
        Object.assign(state, beforeAttempt)
        saveState(state, friend)
        return { outcome: 'skipped-cooldown', retryAt: error.retryAt }
      }
      genError = error
      log.warn?.('目的：生成出错：', error?.message)
    }
    const memo = parsePurposeMemo(raw)
    const text = cleanReply(raw, { warn: (message) => log.warn?.(`目的：${message}`) }, getConfig())
    let outcome
    if (!text) {
      outcome = genError ? 'failed' : 'silent' // 模型有权跳过（【状态】跳过 / [沉默]），silent 不硬发
    } else {
      const live = getConfig()
      if (!live.enabled || live.debug || (!channel && (primary !== primaryIdentity?.() || (!friend && ownerId(cfg) !== ownerId(live))))) {
        Object.assign(state, beforeAttempt)
        saveState(state, friend)
        return { outcome: 'unavailable' }
      }
      const where = channel ? (await channel.send(text).catch(error => { log.warn('主动投递失败', error.message); return false }) ? 'sent' : 'failed')
        : friend ? 'qq' : await deliverByCarrier(text, picked.purpose.text, picked.purpose.emotion || '', emotionProfile(picked.purpose.emotion)) // 桌宠气泡只给主人看
      if (where === 'sent') {
        outcome = 'sent' // dispatch 已推气泡或回落 QQ：正常结算次数与心情
      } else if (where === 'silent') {
        outcome = 'silent' // carrier=pet 且关闭回落（或专注模式）：静默，不硬补
      } else if (where === 'failed') {
        outcome = 'delivery-failed' // dispatch 结果不确定：不补发，避免重复
      } else {
        try {
          // 引擎自发发言走 §5.3 私有凭据（enginePolicy）：tickOne 已经用 evaluatePurposeTick
          // 做过全部排程/额度判定，投递时不再过模块包装层门闸——否则策略源账本与引擎账本
          // 双轨漂移（2026-11-04 实测：引擎到点开口反被策略账本旧排程以 cooldown 拦死）。
          // hub 的 enginePolicy 路径自己向策略源 reserve/commit（sent/failed/uncertain），
          // 同时仍照旧走总开关 / 调试模式 / 禁言。
          const cred = friend ? null : engineCredential() // 朋友各有各的账本，仍走引擎自己直投
          // 不带 own:true：这条是别处（目的回合）发的，hub 只把「实际成功发出」的文本记进 saidElsewhere，
          // 主人在 QQ 私聊回复时补进她的上下文（#133 同款桥接；#211 review 后改为按真发出结果记）。
          const deliverOpts: Record<string, any> = { userText: MOOD_PREFIX }
          if (cred) { deliverOpts.enginePolicy = cred; deliverOpts.enginePolicyName = 'purpose' }
          const r = await hub.deliver(chatIdOf(cfg, friend), text, deliverOpts)
          // 真发出去过才算 sent：deliver 返回 {sent, failed}，sent 空 = 一条都没发出去（吞错/拦截/dry-run）
          outcome = r && typeof r === 'object' && String(r.sent || '').trim() ? 'sent' : 'silent'
        } catch (error) {
          outcome = 'delivery-failed'
          log.warn?.('目的：投递失败：', error?.message)
        }
      }
    }
    const following = picked.purpose.kind === 'memory-follow-up'
    if (following && outcome === 'sent') memoryOf()?.markFollowUpAsked?.(ctx.followUp.id)
    // 模型的「待续」不能把事实跟进再复制进 purpose.pending。
    applyPurposeOutcome(state, { now: Date.now(), config, outcome, text, memo: following ? null : memo, planned: picked.purpose })
    if (!friend) reportMood(picked.purpose, outcome, memo, chatIdOf(cfg, friend))
    saveState(state, friend)
    log.info?.(`目的：回合结束 ${outcome}（今天第 ${state.countToday} 次）`)
    return { outcome, text, memo }
  }

  // 把 formGoalHypotheses 刚结算的反馈计数并进长期账本（状态文件按 normalize 洗字段）。
  function mergeNeedFeedback(state, stats) {
    if (!stats || typeof stats !== 'object') return
    const cur = state.needFeedback && typeof state.needFeedback === 'object' ? state.needFeedback : {}
    for (const need of PURPOSE_NEEDS) {
      const s = stats[need]
      if (!s || typeof s !== 'object') continue
      const slot = cur[need] || (cur[need] = { positive: 0, negative: 0, neutral: 0 })
      slot.positive = clampInt((Number(slot.positive) || 0) + (Number(s.positive) || 0), 0, 0, 9999)
      slot.negative = clampInt((Number(slot.negative) || 0) + (Number(s.negative) || 0), 0, 0, 9999)
      slot.neutral = clampInt((Number(slot.neutral) || 0) + (Number(s.neutral) || 0), 0, 0, 9999)
    }
    state.needFeedback = cur
  }
  const { brokerReview } = createBroker({ moodOf, memoryOf, chatIdOf, getConfig, hub, log, mood, memory, personaText })
  // 心情模块关着时 feel/nudge 自己静默（旧行为：mood 关闭 nudge 自静默）。
  function reportMood(purpose, outcome, memo = null, chatId = '') {
    if (outcome !== 'sent') return
    const m = moodOf()
    if (!m) return
    const emotion = resolveEmotion(emotionItems(), purpose?.emotion)
    // 向量：这一轮的情绪抬一手（它自己会按心情的半衰期衰减）
    if (emotion && typeof m.feel === 'function') {
      try { m.feel(emotion, { weight: 0.45 }) } catch {}
    }
    if (typeof m.nudge !== 'function') return
    const table = { affectionate: 5, excited: 5, proud: 4, amused: 4, lonely: -3, bored: -2, worried: -2, envious: -2, content: 0 }
    const delta = table[emotion] || 0
    const feel = Math.max(-10, Math.min(10, Number(memo?.feelings?.moodDelta) || 0))
    const total = delta + feel
    if (!total) return
    try { m.nudge(total, `主动搭话：${String(purpose?.text || '').slice(0, 20)}`, chatId) } catch {}
  }

  /** 主人（或朋友）最近真的发过来的几句话，越靠后越新。追问的提示词要拿它当真实上下文。 */
  function recentInbound(cfg, friend = '', limit = 2) {
    const ownerKey = chatIdOf(cfg, friend)
    try {
      const rows = []
      for (const day of (hub.chatLogDays?.() || []).slice(-2)) {
        for (const e of hub.chatLogOf?.(day) || []) {
          if (!e || e.forgottenAt) continue
          if (String(e.chatId) !== ownerKey) continue
          if (e.who === 'bot') continue // 只看对方说的话，她自己说的上面已经有了
          const text = String(e.text || '').replace(/\s+/g, ' ').trim()
          if (text) rows.push({ text, at: Number(e.t) || 0 })
        }
      }
      return rows.slice(-limit)
    } catch { return [] }
  }

  const { maybeNudge } = createNudge({ chatIdOf, nudgeFile, recentInbound, state, getConfig, hub, log })
  // ---------- 对外 ----------
  /**
   * 引擎自发发言的 §5.3 私有凭据：deliver 的 enginePolicy 路径会直接向这个策略源对象
   * reserve（走策略源账本：安静时段/额度/在途串行，不再有第二本排程），结算由 hub 按
   * 真实发送结果 commit。宿主装配策略源后经 setEnginePolicySource 注入；没注入时
   * enginePolicy=null → deliver 走旧路径直投（与改造前行为一致）。
   */
  let enginePolicySource = null
  function setEnginePolicySource(p) { enginePolicySource = p || null }
  function engineCredential() { return enginePolicySource }

  /** 到点就跑一轮，跑了返回 true。 */
  async function tickOne(cfg, config, friend = '') {
    const now = Date.now()
    const state = loadState(config, now, friend)
    if (!channel && !friend && await maybeNudge(cfg, config, state, now)) return true
    if (channel ? channel.busy() : hub.systemSessionCooldown?.('purpose', { key: friend })) return false
    const env = {
      enabled: true, modeOk: true, dshReady: true, paused: false, ownerAllowed: true,
      busy: false, friendOk: true, budgetBlocked: false, // Aurabot 无 token 预算/好友探测服务，恒可用（留 env 位）
      ownerIdleMs: now - lastPrivateAt(cfg, friend),
    }
    const verdict = evaluatePurposeTick({ now, config, state, env })
    if (verdict.action !== 'run') {
      if (verdict.reason !== 'waiting') markPurposeSkip(state, { now, reason: verdict.reason, nextFireAt: verdict.nextFireAt || state.nextFireAt })
      saveState(state, friend)
      return false
    }
    await runOnce({ reason: friend ? '定时（白名单）' : '定时', config, state, friend })
    return true
  }

  /** 主人和白名单的朋友各算各的，一次最多找一个人，不一口气群发。
   *  人格卡的性格覆写（胆量/话多/黏人地板）只作用于主人这条线；朋友的排程沿用基础配置。 */
  async function tick() {
    // 小闹钟优先（P2b 迁入）：到点的闹钟先于目的回合同；闸门（总开关/目的引擎/小闹钟开关）在 tickReminders 内判
    if (channel && !channel.available()) return false
    if (await tickReminders()) return true
    const cfg = getConfig()
    const config = purposeConfig(cfg)
    if (!config.enabled || !ownerId(cfg)) return false
    const ownerConfig = applyPersonaOverrides(config, personaOf(cfg))
    if (channel) return tickOne(cfg, ownerConfig)
    if (!isMuted?.(chatIdOf(cfg)) && !memoryOf()?.dislikes?.(ownerId(cfg)) && await tickOne(cfg, ownerConfig)) return true
    for (const qq of cfg.speakUp?.allow || []) {
      if (String(qq) === String(ownerId(cfg)) || isMuted?.(chatIdOf(cfg, qq)) || memoryOf()?.dislikes?.(qq)) continue
      if (await tickOne(cfg, config, String(qq))) return true
    }
  }

  /** 手动触发（面板「现在就让她来找我」）：跳过排程类闸门，不跳过总开关/禁言。 */
  async function fire(reason = '手动') {
    const cfg = getConfig()
    const config = applyPersonaOverrides(purposeConfig(cfg), personaOf(cfg))
    if (!config.enabled) return { outcome: 'disabled' }
    if (!channel && isMuted?.(chatIdOf(cfg))) return { outcome: 'muted' }
    if (!channel && memoryOf()?.dislikes?.(ownerId(cfg))) return { outcome: 'disliked' }
    if (!ownerId(cfg)) return { outcome: 'no-owner' }
    const state = loadState(config)
    return runOnce({ reason, config, state, force: true })
  }

  /** 同步返回（host.js:401 / 概览页依赖），至少含 count。 */
  function state() {
    // 走 loadState 而不是裸 readJson：心情向量的一次性迁移挂在 loadState 上，
    // 面板/命令先调 state() 的路径也必须触发它（否则只有主动搭话才会迁移）。
    const normalized = loadState(purposeConfig(getConfig()))
    return {
      count: normalized.countToday,
      countToday: normalized.countToday,
      day: normalized.day,
      nextFireAt: normalized.nextFireAt,
      lastOutcome: normalized.lastOutcome,
      lastPurpose: normalized.lastPurpose,
      // 小闹钟（P2b 迁入）：面板/调试要看「她现在挂着哪些闹钟」
      reminders: reminderList(),
    }
  }

  /** 面板摘要（不含提示词全文）。 */
  function status() {
    const config = purposeConfig(getConfig())
    return summarizePurposeState(loadState(config), { config, emotions: emotionItems() })
  }

  /** 零副作用预览：真收素材、真拼提示词，但不写状态、不生成、不投递。 */
  async function preview() {
    const cfg = getConfig()
    const config = purposeConfig(cfg)
    const now = Date.now()
    const state = structuredClone(loadState(config, now))
    const ctx = await prepare(cfg, config, state, now)
    const lastMasterAt = ctx.lastMasterAt
    const picked = selectPurpose({
      seeds: ctx.seeds, goals: ctx.goals, pending: state.pending, history: state.history,
      config, drives: ctx.drives, now, lastMasterAt, emotions: emotionItems(),
    })
    const prompt = picked.purpose ? promptFor(cfg, config, picked.purpose, { ...ctx, candidates: picked.candidates }, state, now) : ''
    return {
      stats: ctx.materials.stats,
      materials: ctx.materials.items.map((m) => ({ kind: m.kind, source: m.source, who: m.who, text: m.text, scoredEmotion: m.scoredEmotion || '' })),
      drives: ctx.drives,
      goals: ctx.goals.slice(0, 5).map((g) => ({ owner: g.owner, domain: g.domain, intent: g.intent, confidence: g.confidence, risk: g.risk, status: g.status })),
      candidates: picked.candidates.map((c) => ({ owner: c.goalOwner, need: c.need, action: c.action, text: c.text, confidence: c.confidence, risk: c.risk })),
      selected: picked.purpose && { text: picked.purpose.text, need: picked.purpose.need, action: pAction(picked.purpose), owner: picked.purpose.goalOwner, confidence: picked.purpose.confidence },
      prompt,
    }
  }
  const pAction = (p) => p.action || ''

  /** 每轮附在消息末尾的驱动提示（零风险的提示层对接：只影响语气倾向，不改变工具与权限）。 */
  function drivesRule() {
    const cfg = getConfig()
    if (cfg.enabled === false) return ''
    // P1/Q1 默认开：键缺省（undefined）也掺驱动；只有主人显式关过（false）才静默。
    if (((cfg.ext && cfg.ext.purpose) || {}).enabled === false) return ''
    const s = readJson(stateFile(), null)
    if (!s) return ''
    const drives = s.drives || {}
    const top = PURPOSE_NEEDS
      .map((need) => ({ need, label: NEED_LABELS[need] || need, score: Number(drives[need]) || 0 }))
      .filter((x) => x.score >= 0.35)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
    if (!top.length) return ''
    return `（你最近心里比较想要：${top.map((t) => t.label).join('、')}。它会自然影响你想聊什么，不用说出来。）`
  }

  // ---------- 安静时段派生观察哨（模块装配时打一次） ----------
  // purposeConfig 派生出安静时段后在这里 log 出来，防「配置语义≠代码语义」再犯：
  // 2026-11-16 用户设醒着 7~24 被旧派生当成全天、整夜唤醒的报障回归观察哨。
  // 刻意只在 createPurpose（模块 setup）时打一次、不在每分钟 tick 里打——
  // 冷却路径有「不记自己的日志」契约（system-session-backoff.test.js 锁的行为）。
  {
    const bootConfig = purposeConfig(getConfig())
    log.info?.(`目的：醒着窗口派生安静时段 ${bootConfig.quietStart} ~ ${bootConfig.quietEnd}（起止相同 = 不启用安静时段）`)
  }

  return { tick, fire, state, status, preview, run: fire, drivesRule, brokerReview, setEnginePolicySource, addReminder, closeReminder, reminders: reminderList }
}
