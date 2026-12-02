import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { videoService } from './service.ts'
import { registerVideoTool } from './tool.ts'
import { videoReview } from './review.ts'

export { videoFile, videoReady, minimaxBody, clampResolution, customRequestParts, fillUrl, fillJson, dotted, parseHeaders, MINIMAX_MODELS, RATIOS, RESOLUTIONS } from './providers.ts'
export const name = '生视频'
export const usage = '先配置视频生成服务，再在聊天中描述所需的视频。按当前会话的提示确认后，生成结果会发回该会话。'
export const version = '2.0.0'
export const description = '生成视频，按当前会话确认并投递'

export function apply(ctx: PluginContext) {
  const service = videoService(ctx)
  registerVideoTool(ctx, service, videoReview(ctx))
  return { checkService: service.ready, testService: () => service.generate('蓝色圆点缓慢向右移动', { seconds: 4 }) }
}
