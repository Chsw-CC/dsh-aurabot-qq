import type { PluginContext } from '../../../src/types/plugin/ctx.ts'

export { Config } from './config.ts'
export { withChatSettings } from './context/settings.ts'
export { createHub } from './hub.ts'

export const name = '对话引擎'
export const usage = '在这里调整已接入平台的会话回复行为，包括机器人在群聊中的接话方式。'
export const version = '2.0.0'
export const description = '所有已接入平台共用的 AI 对话引擎设置'

export type { RoomTimeline } from '../../../src/types/plugin/services.ts'

export function apply(ctx: PluginContext) {
  ctx.reminder?.add(
    '【打断控制】默认你的思考与回复都允许被用户新发消息打断（无需输出标签）。仅当你即将执行预计耗时较长的多步任务（如批量修改文件、长耗时编译/工具操作）且不希望被中途消息打断时，在输出中显式附上 <interruptible value="false"/>（该标签不会发给对方，本轮结束后自动恢复默认可打断）。',
  )
}
