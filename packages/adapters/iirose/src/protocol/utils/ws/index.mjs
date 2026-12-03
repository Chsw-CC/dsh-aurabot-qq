export { sendAndWaitForResponsePrefixes } from './response.mjs'
export function IIROSE_WSsend(bot, payload) {
  bot.transmit(payload)
  return true
}
