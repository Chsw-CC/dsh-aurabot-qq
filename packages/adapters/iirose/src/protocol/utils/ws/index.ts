export { sendAndWaitForResponsePrefixes } from './response.ts'
export function IIROSE_WSsend(bot, payload) {
  bot.transmit(payload)
  return true
}
