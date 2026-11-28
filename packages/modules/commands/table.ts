import { chatSettingsKey, roomSettings } from '../../../src/chat/policy/room-settings.ts'
import { targetOfRoom } from '../../../src/core/bot/room.ts'
import { policyFor } from '../../../src/chat/policy/rules/group.ts'
import type { BotLike } from '../../../src/types/adapter/bot.ts'
import type { CommandInfo } from '../../../src/types/plugin/pipeline.ts'
import { runEffortCommand } from './effort-command.ts'
import { runGroupSettingsCommand } from './group-settings-command.ts'
import type { Mutes } from './mutes.ts'
import { runPermissionsCommand } from './permissions-command.ts'

export interface ChatRef {
  kind: 'private' | 'group'
  chatId: string
  groupId: string
  userId: string
  platform: string
  botId: string
  nickname?: string
}

export interface CommandEnv {
  getConfig(): any
  setConfig(next: any): void
  mutes: Mutes
  chat: {
    stats(): { received?: number; sent?: number }
    resetChat(room: string): unknown
    joinTopic(room: string): unknown
    leaveTopic(room: string): unknown
    modelFor(chat: unknown): any
  }
  mood?: { label(): string; nudge?(delta: number, reason: string): void } | null
  memory?: { add(item: Record<string, unknown>): { ok: boolean; message?: string } } | null
  bot(): BotLike
  commands(): CommandInfo[]
  ownerStillCurrent(): boolean
  reasoningFor(provider: string, model: string): Promise<any>
  log?: { warn(...args: unknown[]): void }
}

export interface BuiltinCommand {
  name: string
  aliases: string[]
  description: string
}

export const BUILTIN: BuiltinCommand[] = [
  { name: 'help', aliases: ['帮助', '命令', 'h'], description: '看这份命令列表' },
  { name: 'permissions', aliases: ['权限', 'perms'], description: '主人私聊管理权限：/权限 查看用法' },
  { name: 'groupsettings', aliases: ['群设置'], description: '主人私聊管理群发言和记忆：/群设置 查看用法' },
  { name: 'silent', aliases: ['闭嘴', '安静', '静音', 'shutup', 'mute'], description: '这里先不说话；/silent 30 表示 30 分钟' },
  { name: 'active', aliases: ['说话', '醒醒', '解除静音', 'unmute'], description: '解除闭嘴' },
  { name: 'quiet', aliases: ['少说', '话少'], description: '这个群里只在被叫到时说话，不插话' },
  { name: 'chatty', aliases: ['多说', '话多'], description: '这个群里话多一点，更爱插话' },
  { name: 'normal', aliases: ['正常'], description: '这个群恢复默认的插话频率' },
  { name: 'effort', aliases: ['思考', '思考强度'], description: '查看或切换当前聊天的模型思考档位' },
  { name: 'status', aliases: ['状态'], description: '看她现在的状态' },
  { name: 'mood', aliases: ['心情'], description: '看她现在的心情' },
  { name: 'remember', aliases: ['记住', '记一下'], description: '让她记住一件事，如 /remember 我不吃香菜' },
  { name: 'speak', aliases: ['搭话', '主动搭话'], description: '管主动搭话名单：/speak、/speak add ID、/speak del ID' },
  { name: 'reset', aliases: ['重开'], description: '这个聊天重新开始（旧对话在 DSH 侧栏里还能找回）' },
  { name: 'on', aliases: ['开机'], description: '打开总开关' },
  { name: 'off', aliases: ['关机'], description: '关掉总开关（之后除了命令什么都不回）' },
]

export const SENSITIVE = new Set(['permissions', 'groupsettings'])

export async function runBuiltin(name: string, arg: string, chat: ChatRef, env: CommandEnv): Promise<string> {
  const { getConfig, setConfig, mutes, mood, memory } = env
  const cfg = getConfig()
  const inGroup = chat.kind === 'group'
  const here = inGroup ? '这个群' : '这里'
  const target = targetOfRoom(chat.chatId)
  const key = target ? chatSettingsKey(target) : ''
  const setGroup = (patch: Record<string, unknown> | null) => {
    if (!key) throw new Error('无法定位当前会话')
    const rooms = { ...cfg.chatRooms }
    const settings = { ...rooms[key] }
    const group = { ...settings.group, ...patch }
    if (!patch) {
      for (const field of ['interjectChance', 'minRelevance', 'proactiveEnabled', 'engagedEnabled']) delete group[field]
    }
    if (Object.keys(group).length) settings.group = group
    else delete settings.group
    if (Object.keys(settings).length) rooms[key] = settings
    else delete rooms[key]
    setConfig({ ...cfg, chatRooms: rooms })
  }
  const deps = { ...env, getConfig, setConfig, bot: env.bot, extraCommands: env.commands(),
    hub: env.chat, ownerStillCurrent: env.ownerStillCurrent }
  switch (name) {
    case 'help':
      return '你可以用的命令：\n' + env.commands().map(c => `/${c.name}${c.aliases.some(a => /[一-龥]/.test(a)) ? '（' + c.aliases.filter(a => /[一-龥]/.test(a)).map(a => '/' + a).join(' ') + '）' : ''}  ${c.description}`).join('\n')
    case 'groupsettings':
      return runGroupSettingsCommand(arg, chat, deps)
    case 'permissions':
      return runPermissionsCommand(arg, chat, deps)
    case 'silent': {
      const minutes = Math.max(0, Math.min(7 * 24 * 60, Number.parseInt(arg, 10) || 0))
      mutes.set(chat.chatId, minutes)
      mood?.nudge?.(-6, '主人让她闭嘴')
      if (inGroup) env.chat.leaveTopic(chat.chatId)
      return minutes ? `好，我在${here}安静 ${minutes} 分钟` : `好，我在${here}先不说话了，想我了发 /active`
    }
    case 'active':
      mutes.clear(chat.chatId)
      mood?.nudge?.(4, '主人让她回来说话')
      if (inGroup) env.chat.joinTopic(chat.chatId)
      return inGroup ? '我回来啦' : '在呢'
    case 'quiet':
      if (!inGroup) return '这个命令要在群里用'
      setGroup({ interjectChance: 0, proactiveEnabled: false, engagedEnabled: false })
      return '好，这个群里没人叫我我就不插话'
    case 'chatty':
      if (!inGroup) return '这个命令要在群里用'
      setGroup({ interjectChance: 0.4, minRelevance: 0.1, proactiveEnabled: true, engagedEnabled: true })
      return '好耶，那我在这个群多说两句'
    case 'normal':
      if (!inGroup) return '这个命令要在群里用'
      setGroup(null)
      return '好，按平常的样子来'
    case 'speak': {
      const [verb = '', target = ''] = String(arg || '').split(/\s+/)
      const list = cfg.speakUp.allow || []
      if (!verb) return list.length ? `主动搭话名单：${list.join('、')}` : '主动搭话名单是空的，用 /speak add ID 加人'
      const id = target.trim()
      if (!id || !/^(add|加|添加|del|rm|删|删除|移除)$/.test(verb)) return '用法：/speak add ID，或 /speak del ID'
      if (/^(add|加|添加)$/.test(verb)) {
        if (list.includes(id)) return `${id} 已经在名单里了`
        setConfig({ ...cfg, speakUp: { ...cfg.speakUp, allow: [...list, id] }, allow: { ...cfg.allow, private: [...new Set([...cfg.allow.private, id])] } })
        return `好，以后也会主动找 ${id}`
      }
      if (!list.includes(id)) return `${id} 不在名单里`
      setConfig({ ...cfg, speakUp: { ...cfg.speakUp, allow: list.filter((x) => x !== id) } })
      return `好，不再主动找 ${id} 了`
    }
    case 'status': {
      const stats = env.chat.stats() || {}
      const until = mutes.until(chat.chatId)
      const lines = [
        `总开关：${cfg.enabled ? '开' : '关'}`,
        ...(mood ? [`心情：${mood.label()}`] : []),
        `今天：收到 ${stats.received || 0} 条，发出 ${stats.sent || 0} 条`,
        `${here}：${until === undefined ? '正常说话' : until === 0 ? '闭嘴中' : '闭嘴到 ' + new Date(until).toLocaleTimeString().slice(0, 5)}`,
      ]
      if (inGroup) {
        const group = roomSettings(cfg, key).group
        const policy = policyFor(group, group.overrides, chat.groupId)
        const proactive = policy.proactiveEnabled !== false && policy.interjectChance > 0
        const engaged = typeof policy.engagedEnabled === 'boolean' ? policy.engagedEnabled : policy.interjectChance > 0
        lines.push(`主动加入话题：${proactive ? '开' : '关'}；窗口内接话：${engaged ? '开' : '关'}`)
      }
      return lines.join('\n')
    }
    case 'effort':
      return runEffortCommand(arg, chat, deps)
    case 'mood':
      return mood ? `现在${mood.label()}` : '心情模块关着'
    case 'remember': {
      if (!memory) return '记忆模块关着'
      if (!arg) return '要我记住什么呀？比如 /remember 我不吃香菜'
      const result = memory.add({ text: arg, aboutName: cfg.ownerName || '主人', about: chat.userId, importance: 0.8, source: 'panel', chatId: chat.chatId })
      if (result.ok) return '记住了'
      env.log?.warn('记忆命令失败：', result.message)
      return '这次记忆保存未确认，请先在记忆面板查看；详细原因请主人查看本机日志。'
    }
    case 'reset':
      env.chat.resetChat(chat.chatId)
      return '好，我们重新开始'
    case 'on':
      setConfig({ ...cfg, enabled: true })
      return '我上线啦'
    case 'off':
      setConfig({ ...cfg, enabled: false })
      return '好，我先下线了。发 /on 叫我回来'
    default:
      return ''
  }
}
