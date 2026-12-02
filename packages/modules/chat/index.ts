import type { PluginContext } from '../../../src/types/plugin/ctx.ts'

export { Config } from './config.ts'
export { withChatSettings } from './context/settings.ts'
export { createHub } from './hub.ts'

export const name = '对话引擎'
export const usage = '在这里调整已接入平台的会话回复行为，包括机器人在群聊中的接话方式。'
export const version = '2.0.0'
export const description = '所有已接入平台共用的 AI 对话引擎设置'

export type { RoomTimeline } from '../../../src/types/plugin/services.ts'

export function apply(_ctx: PluginContext) {}
