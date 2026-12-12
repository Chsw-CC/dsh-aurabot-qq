export function waitForResponse(bot, payload, prefixes, options = {}) {
  return bot.wait(payload, prefixes, options)
}
export async function sendAndWaitForResponsePrefixes(bot, payload, prefixes, timeout?: number) {
  return (await bot.wait(payload, prefixes, { timeout })).data
}
