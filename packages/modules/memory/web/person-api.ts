import React from '../../../../client/core/ui/react.ts'
import { get, getCached, post } from '../../../../client/core/api/api.ts'

export const MemoryAccounts = React.createContext({ bots: [], current: '' })
export const PersonBot = React.createContext(null)

// 人物墙、详情及其编辑操作必须使用同一个机器人，缓存键也包含作用域。
export function usePersonApi() {
  const bot = React.useContext(PersonBot)
  if (!bot) return { get, getCached, post }
  const query = new URLSearchParams({ platform: bot.platform, botId: bot.botId })
  const scoped = (path: string) => path + (path.includes('?') ? '&' : '?') + query
  return {
    get: (path: string) => get(scoped(path)),
    getCached: (path: string) => getCached(scoped(path)),
    post: (path: string, body?) => post(scoped(path), body),
  }
}
