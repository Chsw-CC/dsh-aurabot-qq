import { sandboxAdapterId } from '../../../src/core/bot/sandbox.ts'

interface Account { id: string; platform: string; selfId?: string; nickname?: string; instanceId?: string }

export function resetTargets(rows: Account[]) {
  const accounts = new Map<string, Account>()
  for (const row of rows) {
    if (!row.id || !row.platform || row.platform === 'sandbox' || row.instanceId === sandboxAdapterId) continue
    accounts.set(JSON.stringify([row.platform, row.id]), row)
  }
  return [...accounts.values()]
}

// 逐个复用单账号接口，保留忙碌检查和登录身份校验，不清除用量。
export async function resetAccounts(rows: Account[], post) {
  const failed: string[] = []
  let done = 0
  for (const { id, platform, selfId, nickname } of resetTargets(rows)) {
    try {
      const result = await post('/sessions/reset', { platform, botId: id, selfId: selfId || '' })
      if (!result.ok) throw Error(result.message || '归档失败')
      done++
    } catch (error) {
      failed.push(`${nickname || id}（${platform}）${error.message}`)
    }
  }
  return { done, failed }
}
