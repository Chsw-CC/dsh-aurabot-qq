import { listMembership } from '../../inbound/filter/global-access.ts'
import type { CommandInfo } from '../../../types/plugin/pipeline.ts'

const COMMAND_GRANTS = {
  help: '查看自己可用的命令',
  status: '查看机器人运行状态',
  mood: '查看机器人心情',
  reset: '归档自己的私聊会话，下一条消息开新会话',
  silent: '暂停自己的私聊回复',
  active: '恢复自己的私聊回复',
  sing: '在自己的私聊使用翻唱服务',
}

export const DELEGATED_COMMANDS = Object.keys(COMMAND_GRANTS)
const OWN = new Set(['commands', 'shangxueink/commands', 'song'])
const EXT =
  /^ext:(?:[a-z][a-z0-9-]{1,39}|[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9][a-z0-9-]{0,39}):[A-Za-z0-9一-龥_-]+$/

export function commandKey(info: Pick<CommandInfo, 'name' | 'module'>): string {
  if (OWN.has(info.module)) return DELEGATED_COMMANDS.includes(info.name) ? info.name : ''
  const key = `ext:${info.module}:${info.name}`
  return EXT.test(key) ? key : ''
}

export function isDelegatedCommandKey(key) {
  return DELEGATED_COMMANDS.includes(key) || EXT.test(key)
}

export function delegatedCommandCatalog(commands: CommandInfo[] = []) {
  return [
    ...DELEGATED_COMMANDS.map((key) => ({
      key,
      label: `/${key}`,
      description: COMMAND_GRANTS[key],
      group: '命令',
    })),
    ...commands.flatMap((cmd) => {
      const key = OWN.has(cmd.module) ? '' : commandKey(cmd)
      return key
        ? [
            {
              key,
              label: `/${cmd.name} · ${cmd.module}`,
              description: cmd.description || '执行模块命令',
              group: '扩展命令',
            },
          ]
        : []
    }),
  ]
}

export function canDelegate(
  cfg,
  session: {
    type?: string
    isPrivate?: boolean
    userId?: string
    authority?: number
    bot?: { platform?: string; id?: string }
  },
  key: string,
): boolean {
  const isPrivate = session?.isPrivate ?? session?.type === 'private'
  const level = session?.authority ?? 1
  if (
    !isPrivate ||
    !Number.isInteger(level) ||
    level < 2 ||
    level > 4 ||
    !isDelegatedCommandKey(key)
  )
    return false
  const userId = String(session.userId || '')
  if (!userId || !(cfg.commandAllow?.[key] || []).map(String).includes(userId)) return false
  if (session.bot) {
    const { platform, id } = session.bot
    return Boolean(
      platform &&
        id &&
        listMembership(
          cfg.inboundAccess,
          { platform, id },
          { type: 'private', channelId: userId, userId },
          false,
        ) === 'whitelisted',
    )
  }
  return (cfg.allow?.private || []).map(String).includes(userId)
}
