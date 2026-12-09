import type { AdapterSpec } from '../../../../../src/types/adapter/adapter.ts'
import type { VoiceResolver } from '../../../../../src/core/message/element/voice-element.ts'
import { OneBotBot, type OneBotBotInit, type OneBotCall } from './bot.ts'

export { OneBotBot }
export { inboundOf } from './inbound.ts'
export type { OneBotBotInit, OneBotCall }

export interface OneBotV11SpecOptions extends OneBotBotInit {
  name?: string
}

export function createOneBotV11Spec(options: OneBotV11SpecOptions): AdapterSpec {
  const bot = new OneBotBot(options)
  return {
    platform: 'qq',
    name: options.name || 'QQ（OneBot v11）',
    async connect() {
      if (!options.isConnected()) throw new Error('OneBot 网关还没连上')
      bot.markOnline()
      await bot.discoverNativeActions()
      return bot
    },
    async disconnect() {
      bot.markOffline('适配器断开')
    },
  }
}
