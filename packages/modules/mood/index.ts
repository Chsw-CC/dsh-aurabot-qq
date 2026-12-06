import { isOwnerRoom } from '../../../src/core/config/owners.ts'
import { join } from 'node:path'
import { sandboxAdapterId } from '../../../src/core/bot/sandbox.ts'
import { configForBot, resolveBotRef, type BotRef } from '../../../src/core/config/bot-overrides.ts'
import { boundPersona } from '../../../src/persona/bindings.ts'
import { listPersonas, personaDataDir, personaNow } from '../../../src/persona/personas.ts'
import { createMood } from './state.ts'

/**
 * 事件里的说话人标签：主人用主人名，其他人用「群名片/昵称(QQ)」。
 * QQ 号能区分同名/改过群名片的群友，避免心情记录把「谁干的」记混。
 */
function speakerLabel(a, cfg) {
  if (a.owner) return cfg.ownerName || a.nickname || '主人'
  const nick = String(a.nickname || '').trim()
  const qq = String(a.userId || '').trim()
  if (nick && qq) return `${nick}(${qq})`
  return nick || (qq ? `QQ ${qq}` : '有人')
}

export const name = '心情'
export const usage = '在这里查看机器人的当前心情，并调整心情对表情、语音和回复节奏的影响。'

export const version = '1.0.0'

export const description = '她的心情：会随聊天起伏，影响表情 / 语音频率和回复快慢'

export const tab = 'mood'

export function apply(ctx, config) {
  const fallbackStore = new Map<string, ReturnType<typeof createMood>>()
  const defaultBotRef = (): BotRef => {
    const list = ctx.bots?.list?.() || []
    const primary = list.find((b) => b.platform !== 'sandbox') || list[0]
    if (primary) return { platform: primary.platform, botId: primary.id }
    const owner = (ctx.root.config.owners || []).find((o) => o?.platform && o?.botId)
    if (owner) return { platform: owner.platform, botId: owner.botId }
    return undefined
  }
  const moodFor = (bot?: BotRef) => {
    const target = resolveBotRef(bot) ?? resolveBotRef(defaultBotRef())
    const legacyFilePath = () => {
      const cfg = ctx.root.config
      const personaId = target
        ? boundPersona(cfg, { platform: target.platform, botId: target.botId, type: 'group', id: '' })
        : personaNow(cfg)
      return personaDataDir(cfg, personaId, 'mood.json')
    }
    if (typeof ctx.forBot === 'function') {
      return ctx.forBot(
        target,
        (scope) =>
          createMood({
            getConfig: () => ctx.root.config,
            getMoodConfig: () => scope.config,
            filePath: () => join(scope.dataDir(), 'mood.json'),
            legacyFilePath,
            dsh: ctx.harness,
            log: ctx.logger,
            generate: ctx.ask,
            active: () => ctx.scope.isActive && !scope.signal.aborted,
            available: () => ctx.services.has('llm'),
          }),
        { key: 'mood-state' },
      )
    }
    const key = target ? target.key : '_default'
    let inst = fallbackStore.get(key)
    if (!inst) {
      const dir = typeof ctx.dataDir === 'function' ? ctx.dataDir('bots', target?.platform || '_default', target?.botId || '_default') : undefined
      inst = createMood({
        getConfig: () => ctx.root.config,
        getMoodConfig: () => configForBot(ctx.root.config, 'mood', target),
        ...(dir ? { filePath: () => join(dir, 'mood.json'), legacyFilePath } : {}),
        dsh: ctx.harness,
        log: ctx.logger,
        generate: ctx.ask,
        active: () => ctx.scope?.isActive !== false,
        available: () => ctx.services?.has?.('llm') ?? false,
      })
      fallbackStore.set(key, inst)
    }
    return inst
  }
  const botFromReq = (req): BotRef => {
    const q = (ctx.server?.query ?? ctx.http?.query)?.(req) || {}
    if (q.platform && q.botId) return { platform: q.platform, botId: q.botId }
    return undefined
  }
  const listBots = (connectionsOverride?: Array<Record<string, any>>) => {
    const cfg = ctx.root.config
    const seen = new Map<string, Record<string, any>>()
    const configured = Array.isArray(connectionsOverride)
      ? connectionsOverride
      : ctx.services?.get?.('bot-connections')?.list?.() || []
    for (const row of Array.isArray(configured) ? configured : []) {
      if (!row || row.instanceId === sandboxAdapterId || row.instance === sandboxAdapterId) continue
      const ref = resolveBotRef({ platform: row.platform, botId: row.id || row.botId || row.instanceId })
      if (!ref) continue
      seen.set(ref.key, {
        key: ref.key,
        platform: ref.platform,
        botId: ref.botId,
        instanceId: row.instanceId || row.instance || '',
        selfId: row.selfId || '',
        appId: row.appId || '',
        nickname: row.nickname || '',
        avatar: row.avatar || '',
        status: row.status || 'offline',
        stage: row.stage || (row.status === 'online' ? 'connected' : 'offline'),
        statusReason: row.reason || '',
        enabled: row.enabled !== false,
        adapterEnabled: row.adapterEnabled !== false,
      })
    }
    for (const bot of ctx.bots?.list?.() || []) {
      const ref = resolveBotRef(bot)
      if (!ref || bot.id === sandboxAdapterId || ref.platform === 'sandbox') continue
      const prev = seen.get(ref.key)
      seen.set(ref.key, {
        key: ref.key,
        platform: ref.platform,
        botId: ref.botId,
        instanceId: prev?.instanceId || '',
        selfId: prev?.selfId || bot.selfId || '',
        appId: prev?.appId || '',
        nickname: prev?.nickname || bot.user?.name || '',
        avatar: prev?.avatar || bot.user?.avatar || '',
        status: prev?.status || 'online',
        stage: prev?.stage || 'connected',
        statusReason: prev?.statusReason || '',
        enabled: prev ? prev.enabled : true,
        adapterEnabled: prev ? prev.adapterEnabled : true,
      })
    }
    if (typeof ctx.botScopes === 'function') {
      for (const scope of ctx.botScopes()) {
        if (scope.platform === '_default' || scope.platform === 'sandbox' || scope.botId === sandboxAdapterId) continue
        if (!seen.has(scope.key)) {
          seen.set(scope.key, {
            key: scope.key,
            platform: scope.platform,
            botId: scope.botId,
            instanceId: '',
            selfId: '',
            appId: '',
            nickname: '',
            avatar: '',
            status: 'offline',
            stage: 'offline',
            statusReason: '',
            enabled: true,
            adapterEnabled: true,
          })
        }
      }
    }
    const personas = listPersonas()
    const fallbackPersona = cfg?.persona?.current || ''
    return [...seen.values()].map((meta) => {
      const target = { platform: meta.platform, botId: meta.botId, type: 'group' as const, id: '' }
      let personaId = boundPersona(cfg, target)
      if (personaId === fallbackPersona && meta.instanceId && meta.instanceId !== meta.botId) {
        personaId = boundPersona(cfg, { ...target, botId: meta.instanceId })
      }
      const personaName = personas.find((p) => p.id === personaId)?.name || personaId
      const s = moodFor({ platform: meta.platform, botId: meta.botId }).state()
      const { history: _history, ...summary } = s
      return {
        ...meta,
        personaId,
        personaName,
        ...summary,
      }
    })
  }

  // 理由的相对时间每轮变化，和相关记忆一样放进本轮消息，避免上下文快照膨胀。
  // 带上当前 chat：只在原因所属的聊天里显示「因为…」，别的私聊/群不继承。
  ctx.on('prompt', (content, { chat }) => {
    if (chat.kind === 'system') return content
    const line = moodFor(chat).contextLine(chat)
    return line ? [...content, { type: 'text', text: line }] : content
  })
  ctx.on('activity', (a) => {
    const cfg = ctx.root.config
    const m = moodFor(a.chatId)
    const moodCfg = typeof ctx.configForBot === 'function' ? ctx.configForBot(a.chatId) : configForBot(cfg, 'mood', a.chatId)
    if (a.kind === 'in' && a.text) m.observe(a.text, speakerLabel(a, cfg), { direct: a.direct, owner: a.owner, chatId: a.chatId })
    if (a.kind === 'silent' && a.text && moodCfg.judge) m.observe(a.text, speakerLabel(a, cfg), { silent: true, chatId: a.chatId })
    // 模型判心情（开了才判）：系统提醒开头的是她自己主动找人
    if (a.kind === 'out' && a.reply && !String(a.chatId).startsWith('system:')) {
      const speakUp = String(a.userText).startsWith('【系统提醒')
      m.judge({ userText: a.userText, reply: a.reply, who: /^(?:group|channel):/.test(String(a.chatId)) ? '群里的人' : isOwnerRoom(cfg, a.chatId) ? cfg.ownerName || '主人' : '对方', origin: speakUp ? 'speak-up' : 'user', chatId: a.chatId }).catch(() => {})
    }
  })
  // 心情历史单独取：/state 只带摘要，避免面板轮询把最多 200 条历史一起传
  ctx.server.get('/mood/history', async (req) => ({ ok: true, history: moodFor(botFromReq(req)).state().history || [] }))
  // 心情项（情绪向量）单独取：面板「此刻的情绪」按需拉，不塞进 /state 轮询。
  // 与 /mood/history 同一口径：/state 只给摘要（emotionsItems 已随 state 下发，这里是完整版）。
  ctx.server.get('/mood/emotions', async (req) => {
    const s = moodFor(botFromReq(req)).state()
    return { ok: true, items: s.emotionsItems, vector: s.emotions, at: s.emotionsAt, top: s.emotionTop }
  })
  ctx.server.get('/mood/bots', async () => ({ ok: true, bots: listBots() }))

  return {
    forBot: moodFor,
    listBots,
    current: (bot?: BotRef) => moodFor(bot).current(),
    label: (bot?: BotRef) => moodFor(bot).label(),
    state: (bot?: BotRef) => moodFor(bot).state(),
    effects: (bot?: BotRef) => moodFor(bot).effects(),
    nudge: (d, reason, chatId = '', bot?: BotRef) => moodFor(bot ?? chatId).nudge(d, reason, chatId),
    feel: (emotion, opts: Record<string, any> = {}) => moodFor(opts?.bot ?? opts?.chatId).feel(emotion, opts),
    importEmotions: (raw, opts: Record<string, any> = {}) => moodFor(opts?.bot).importEmotions(raw, opts),
    emotions: (bot?: BotRef) => moodFor(bot).emotions(),
    emotionProfile: (key, bot?: BotRef) => moodFor(bot).emotionProfile(key),
    observe: (text, who, opts: Record<string, any> = {}) => moodFor(opts?.bot ?? opts?.chatId).observe(text, who, opts),
    judge: (args: Record<string, any>) => moodFor(args?.bot ?? args?.chatId).judge(args),
    contextLine: (chat) => moodFor(chat).contextLine(chat),
  }
}
