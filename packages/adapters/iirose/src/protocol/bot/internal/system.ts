import { internalMethods } from './base.ts'
import { IIROSE_WSsend } from '../../utils/ws/index.ts'
import getForumFunction from '../../encoder/system/forum/getForum.ts'
import getTasksFunction from '../../encoder/system/tasks/getTasks.ts'
import getMomentsFunction from '../../encoder/user/moments/getMoments.ts'
import getLeaderboardFunction from '../../encoder/system/leaderboard/getLeaderboard.ts'
import summonDiceFunction from '../../encoder/system/room/summonDice.ts'
import getUserListFunction from '../../encoder/system/room/GetUserList.ts'
import { CHANGELOG_URL, parseChangelog } from '../../utils/changelog.ts'
import { parseForum } from '../../decoder/messages/system/forum/Forum.ts'
import { parseTasks } from '../../decoder/messages/system/tasks/Tasks.ts'
import { parseMoments } from '../../decoder/messages/user/moments/Moments.ts'
import { parseLeaderboard } from '../../decoder/messages/system/leaderboard/Leaderboard.ts'
export const systemMethods = internalMethods({
  requestUserList() {
    IIROSE_WSsend(this.bot, getUserListFunction())
  },
  async getForum() {
    const response = await this.bot.sendAndWaitForResponse(getForumFunction(), ':-', true)
    if (response) {
      return parseForum(response)
    }
    return null
  },
  async getTasks() {
    const response = await this.bot.sendAndWaitForResponse(getTasksFunction(), ':+', true)
    if (response) {
      return parseTasks(response)
    }
    return null
  },
  async getMoments() {
    const response = await this.bot.sendAndWaitForResponse(getMomentsFunction(), ':=', true)
    if (response) {
      return parseMoments(response)
    }
    return null
  },
  async getLeaderboard() {
    const response = await this.bot.sendAndWaitForResponse(getLeaderboardFunction(), '`#', true)
    if (response) {
      return parseLeaderboard(response)
    }
    return null
  },
  summonDice(diceId) {
    const data = summonDiceFunction(diceId)
    if (data) {
      IIROSE_WSsend(this.bot, data)
    }
  },
  async getChangelog() {
    try {
      const raw = await this.bot.ctx.http.get(CHANGELOG_URL, { responseType: 'text' })
      return parseChangelog(raw)
    } catch (error) {
      this.bot.loggerError('获取版本更新日志失败:', error)
      return null
    }
  },
})
