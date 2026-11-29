/** 同一机器人实例重新登录另一账号时使用独立的模型配置。 */
export function botAccountKey(bot: { platform?: string; id?: string; selfId?: string }) {
  return bot?.platform && bot.id && bot.selfId ? JSON.stringify([bot.platform, bot.id, bot.selfId]) : ''
}
