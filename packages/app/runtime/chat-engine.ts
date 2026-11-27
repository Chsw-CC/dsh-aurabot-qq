import { createHub } from '../../modules/chat-bridge/qq/index.ts'
import { commandList, parseCommand, runCommand } from '../../modules/commands/dispatch.ts'
import {
  canUseDelegatedCommand,
  delegatedCommandKey,
} from '../../../src/chat/policy/rules/delegation.ts'
import { defaultModel, modelReasoning } from '../../../src/core/llm/index.ts'
import type { BotLike } from '../../../src/types/adapter/bot.ts'
import { roomKey, roomOf } from '../../../src/core/bot/room.ts'

export function createChatHub({
  scope,
  bot,
  local,
  ctx,
  getConfig,
  setConfig,
  logger,
  stickers,
  tts,
  modules,
  generate,
  use,
  mutes,
  listModels,
  models,
  deniedTools,
  personaMemoryRuntime,
}) {
  const hub = createHub({
    scope,
    localApi: local,
    dsh: ctx,
    getConfig,
    log: logger.child('chat'),
    bot,
    stickers,
    tts,
    asr: () => modules()?.services?.get?.('asr') ?? null,
    askModel: generate,
    buildTools: where => modules().buildTools(where),
    capabilitiesOf: (id) =>
      typeof modules().capabilitiesOf === 'function' ? modules().capabilitiesOf(id) : [],
    contextProviders: [(args) => modules().contextFor(args)],
    onActivity: (a) => modules().emit('activity', a),
    memoryScore: (text) => use('memory')?.topicScore?.(text) ?? 0,
    dislikes: (qq) => use('memory')?.dislikes?.(qq) ?? false,
    onMemoryCommand: (msg, text) => use('memory')?.handleCommand?.(msg, text),
    onCommand: async (msg, markSensitive, ownerStillCurrent) => {
      const commands = modules().commands()
      const cmd = parseCommand(msg.text, commands)
      if (!cmd) return null
      if (!cmd.ext && !use('commands')) return null
      if (!ownerStillCurrent()) {
        const key = delegatedCommandKey(cmd)
        if (!canUseDelegatedCommand(getConfig(), msg, key))
          return '你没有使用这个命令的权限，请联系主人设置。'
        if (key === 'help') {
          const list = commandList(commands).filter((item) =>
            canUseDelegatedCommand(
              getConfig(),
              msg,
              delegatedCommandKey(parseCommand('/' + item.name, commands)),
            ),
          )
          return (
            '你可以使用的命令：\n' +
            list
              .map((item) => {
                const desc = item.name === 'model' ? '查看或切换当前私聊模型' : item.desc
                return `/${item.name}  ${desc}`
              })
              .join('\n')
          )
        }
      }
      if (cmd.ext) {
        if (cmd.ext.sensitive === true && !markSensitive(cmd.name)) return ''
        return String((await cmd.ext.run(cmd.arg, msg)) ?? '')
      }
      if (['permissions', 'groupsettings'].includes(cmd.name) && !markSensitive(cmd.name)) return ''
      return runCommand(cmd, msg, {
        getConfig,
        setConfig,
        mutes,
        hub,
        bot,
        ownerStillCurrent,
        log: logger,
        mood: use('mood'),
        memory: use('memory'),
        song: use('song'),
        listModels,
        reasoningFor: (provider, model) => modelReasoning(ctx, provider, model, { refresh: true }),
        defaultModel: () => defaultModel(ctx, { model: {} }),
        extraCommands: modules().commands(),
      })
    },
    isMuted: (chatId) => mutes.muted(chatId),
    moodEffects: () => use('mood')?.effects?.() ?? null,
    availableModels: models,
    toolsGeneration: () => (modules() ? modules().generation?.() || 0 : 0),
    hooks: {
      message: (msg) => modules().claim('chat/message', msg),
      reply: (text, info) => modules().filter('reply', text, info),
      secrets: () => [],
      deniedTools: () => deniedTools(),
      groupDecide: (decision, info) => modules().filter('group/decide', decision, info),
      prompt: (content, info) => modules().filter('prompt', content, info),
      items: (items, info) => modules().filter('reply/items', items, info),
      send: (message, info) => modules().filter('chat/before-send', message, info),
      model: (sel, chat) => {
        const account: BotLike = bot()
        const id = chat?.kind === 'private' ? chat.userId : chat?.kind === 'group' ? chat.groupId : ''
        const target = id && account ? { platform: account.platform, botId: account.id, type: chat.kind, id: String(id) } : undefined
        const self = account?.selfId
        const choice = target && self && modules().services.get('llm')?.config?.model.get(target, self)
        return modules().filterSync('model', choice || sel, chat)
      },
      poke: (ev) => modules().claim('poke', ev),
      journal: (row) => modules()?.emit('chat/log', row),
      deliveryScope: (chatId, personaId, selfId) =>
        bot()?.status === 'online' && bot().selfId === selfId
          ? personaMemoryRuntime.captureDelivery(chatId, personaId, selfId)
          : null,
      delivery: personaMemoryRuntime.confirmDelivery,
    },
  })
  return hub
}

const BY_ROOM = new Set([
  'cleanOutbound', 'recentMedia', 'recentImages', 'stickerElement', 'recentFiles', 'stickerOf', 'deliver', 'sendText',
  'sendVoice', 'sendVoiceFile', 'sendFile', 'sendSticker', 'sendImage', 'sendSegments', 'noteProactive', 'runTurnInChat',
  'chatCooldown', 'turnRunning', 'resetChat', 'recentMessagesOf', 'logChat', 'noteSaid', 'saidElsewhereOf', 'proactiveHistoryOf',
  'recallQuote',
])
const BY_SESSION = new Set([
  'turnSendersAllOwner', 'turnDirectFromOwner', 'markSlowNotice', 'turnHasOwner', 'turnSenders', 'chatOfSession', 'personaOf',
  'isOwnedSession', 'lastTextOf', 'prevTextOf', 'speakersOf', 'subagentFor',
])
const BY_CHAT = new Set(['referenceImage', 'pushToSession', 'modelFor'])
const ANY = ['ensureDebugSession', 'debugSay', 'capture', 'simulateTurn', 'maybeReact', 'checkSendableFile', 'receiveOwnerMessage',
  'memoryResetAt', 'filterHistory', 'joinTopic', 'leaveTopic', 'chatLogRevision', 'isFriend', 'localTranscribe', 'ensureWorkspace',
  'forgetChatLog', 'deleteChatLog', 'groupName', 'lastChatAt', 'selfId', 'groupNames']
const BROADCAST = new Set(['remountAll', 'resetPersonChat', 'resetSessions', 'refreshFriends', 'setOutboundGuard', 'setOutboundEngineResolver'])

export function createChatEngines({ registry, create, log }) {
  const hubs = new Map<string, any>()
  const keyOf = (platform: string, id: string) => platform + '/' + id
  function hubFor(bot: BotLike | undefined) {
    if (!bot) return undefined
    const key = keyOf(bot.platform, bot.id)
    let hub = hubs.get(key)
    if (!hub) {
      hub = create(() => registry.get(bot.id, bot.platform), { platform: bot.platform, botId: bot.id })
      hubs.set(key, hub)
      log.info(`对话引擎接入 ${key}`)
    }
    return hub
  }
  const all = () => [...hubs.values()]
  function ofRoom(chatId) {
    const room = roomOf(chatId)
    if (!room) return undefined
    return hubs.get(keyOf(room.platform, room.botId)) ?? hubFor(registry.get(room.botId, room.platform))
  }
  const ofSession = (sessionId) => all().find(hub => {
    try { return Boolean(hub.chatOfSession(sessionId)) } catch { return false }
  })
  const ofChat = (chat) => ofRoom(typeof chat === 'string' ? chat : chat?.chatId)
  const any = () => all().find(hub => hub) ?? hubFor(registry.list()[0])
  const routed = (pick, name) => (key, ...rest) => {
    const hub = pick(key)
    return hub ? hub[name](key, ...rest) : undefined
  }
  const VALUES = new Set(['lastOwnerChatAt', 'lastBotToOwner', 'scope', 'lastChatAt', 'selfId', 'groupNames'])
  const SPECIAL = ['onSessionEvent', 'onMessage', 'onNotice', 'busy', 'sessions', 'sessionHealth', 'stats', 'flushOutbox', 'dispose',
    'lastPrivateAt', 'runSystemTurn', 'subagentFor', 'runSubagentTurn', 'systemSessionCooldown', 'chatLogOf', 'chatLogDays']
  const names = () => [...new Set([...BY_ROOM, ...BY_SESSION, ...BY_CHAT, ...BROADCAST, ...SPECIAL, ...VALUES, ...ANY, ...Object.keys(any() ?? {})])]
  const router = new Proxy({}, {
    ownKeys: () => names(),
    getOwnPropertyDescriptor: (_target, prop) => {
      const name = String(prop)
      if (!names().includes(name)) return undefined
      const value = VALUES.has(name) ? router[name] : (...args) => router[name](...args)
      return { configurable: true, enumerable: true, writable: false, value }
    },
    get(_target, prop) {
      const name = String(prop)
      if (BY_ROOM.has(name)) return routed(ofRoom, name)
      if (BY_SESSION.has(name)) return routed(ofSession, name)
      if (BY_CHAT.has(name)) return routed(ofChat, name)
      if (BROADCAST.has(name)) return (...args) => { let out; for (const hub of all()) out = hub[name](...args); return out }
      if (name === 'onSessionEvent') return (session, event) => { for (const hub of all()) hub.onSessionEvent(session, event) }
      if (name === 'onMessage') return (session, deleted) => hubFor(session.bot)?.onMessage(session, deleted)
      if (name === 'onNotice') return (bot, notice) => hubFor(bot)?.onNotice(notice)
      if (name === 'busy') return () => all().some(hub => hub.busy())
      if (name === 'sessions') return () => Object.assign({}, ...all().map(hub => hub.sessions()))
      if (name === 'sessionHealth') return () => all().flatMap(hub => hub.sessionHealth())
      if (name === 'stats') return () => all().reduce((sum, hub) => {
        for (const [key, value] of Object.entries(hub.stats())) if (typeof value === 'number') sum[key] = (sum[key] || 0) + value
        return sum
      }, {})
      if (name === 'flushOutbox') return async (...args) => {
        const total = { sent: 0, dropped: 0, left: 0 }
        for (const hub of all()) {
          const r = await hub.flushOutbox(...args)
          total.sent += r?.sent || 0; total.dropped += r?.dropped || 0; total.left += r?.left || 0
        }
        return total
      }
      if (name === 'dispose') return () => { for (const hub of all()) hub.dispose(); hubs.clear() }
      if (name === 'lastOwnerChatAt') return Math.max(0, ...all().map(hub => hub.lastOwnerChatAt || 0))
      if (name === 'lastBotToOwner') return all().map(hub => hub.lastBotToOwner).filter(Boolean).sort((a, b) => b.at - a.at)[0] ?? { at: 0, text: '' }
      if (name === 'lastPrivateAt') return (userId) => Math.max(0, ...all().map(hub => hub.lastPrivateAt(userId)))
      const hub = any()
      if (!hub) return undefined
      const value = hub[name]
      return typeof value === 'function' ? value.bind(hub) : value
    },
  })
  const day = (offset: number) => {
    const d = new Date(Date.now() - offset * 86400_000)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const timeline = {
    enabled: () => true,
    read(target, selfId, persona) {
      const room = roomKey(target)
      const hub = ofRoom(room)
      if (!hub) return { room, busy: false, revision: 0, messages: [] }
      const rows = [1, 0].flatMap(n => hub.chatLogOf(day(n), persona || undefined)).filter(row => row.chatId === room && row.text)
      const messages = rows.slice(-40).map(row => ({
        role: row.who === 'bot' || row.uid === selfId ? 'assistant' : 'user', speaker: row.who === 'bot' ? '' : String(row.who || row.uid || ''),
        text: String(row.text), at: Number(row.t) || undefined,
      }))
      return { room, busy: hub.turnRunning(room), revision: hub.chatLogRevision(), messages }
    },
    record(target, selfId, persona, line) {
      const room = roomKey(target)
      ofRoom(room)?.logChat(room, line.role === 'assistant' ? 'bot' : line.speaker, line.text, line.role === 'assistant' ? selfId : '', { at: line.at })
    },
  }
  return { router, hubFor, ofRoom, timeline, list: () => all() }
}
