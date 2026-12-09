export function botAccountKey(bot: { platform?: string; id?: string; selfId?: string }) {
  return bot?.platform && bot.id && bot.selfId
    ? JSON.stringify([bot.platform, bot.id, bot.selfId])
    : ''
}
