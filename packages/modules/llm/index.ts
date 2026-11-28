import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { createLlmFacade } from '../../../src/core/llm/facade.ts'
import { askModel } from '../../../src/core/llm/index.ts'
import { listHostModels } from '../../../src/core/llm/catalog.ts'
import { saveEffort, effortId } from '../../../src/core/config/chat-effort.ts'
import { roomKey } from '../../../src/core/bot/room.ts'
import { modelPreferences } from './selection.ts'

export const name = '模型服务'
export const description = '通过 DeepSeek Harness 提供生成、润色、改写和摘要'

export function apply(ctx: PluginContext) {
  let active = true
  ctx.effect(() => { active = false })
  ctx.provide('llm', createLlmFacade({
    config: { model: modelPreferences(ctx.dataDir('chat-models.json'), () => listHostModels(ctx.harness), () => active,
      (target, choice, effort) => {
        if (!effortId(effort)) throw Error('思考强度无效')
        saveEffort(ctx.root.config, roomKey(target), choice, effort, next => ctx.root.update({ chatEfforts: next.chatEfforts }))
      }) },
    ask: options => askModel(ctx.harness, { cfg: ctx.root.config, ...options }),
    log: ctx.logger,
  }))
}
