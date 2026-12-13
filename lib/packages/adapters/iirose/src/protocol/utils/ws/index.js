export { sendAndWaitForResponsePrefixes } from "./response.js";
export function IIROSE_WSsend(bot, payload) {
    bot.transmit(payload);
    return true;
}
