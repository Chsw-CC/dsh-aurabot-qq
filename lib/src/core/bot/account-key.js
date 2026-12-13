export function botAccountKey(bot) {
    return bot?.platform && bot.id && bot.selfId
        ? JSON.stringify([bot.platform, bot.id, bot.selfId])
        : '';
}
