import { profilesFor, editBinding } from '../../../src/core/config/runtime-profiles.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { createLlmFacade } from '../../../src/core/llm/facade.ts'
import { askModel } from '../../../src/core/llm/index.ts'
import { listHostModels } from '../../../src/core/llm/catalog.ts'
import { saveEffort, effortId } from '../../../src/core/config/chat-effort.ts'
import { roomKey } from '../../../src/core/bot/room.ts'
import { modelPreferences } from './selection.ts'

export const name = '模型服务'
export const botScoped = false
export const usage =
  '选择聊天使用的模型和思考档位。生成、润色、改写和摘要会使用宿主提供的模型服务。'
export const description = '通过 DeepSeek Harness 提供生成、润色、改写和摘要'

export function apply(ctx: PluginContext) {
  ctx.provide(
    'llm',
    createLlmFacade({
      config: {
        model: modelPreferences(
          ctx.dataDir('chat-models.json'),
          () => ctx.signal.aborted ? Promise.resolve([]) : listHostModels(ctx.harness),
          () => ctx.scope.isActive,
          (target, choice, effort) => {
            if (!effortId(effort)) throw Error('思考强度无效')
            saveEffort(ctx.root.config, roomKey(target), choice, effort, (next) =>
              ctx.root.update((current) => ({ ...current, chatEfforts: next.chatEfforts })),
            )
          },
          {
            read(target) {
              const cfg = ctx.root.config
              if (target.type === 'private') return cfg.chatModels.rooms?.[roomKey(target)] ?? null
              const model = profilesFor(cfg, target).group?.model
              if (!model) return null
              const [provider, ...parts] = model.split('::')
              return { provider, model: parts.join('::') }
            },
            write(target, choice) {
              ctx.root.update(current => {
                if (target.type === 'private') {
                  const rooms = { ...current.chatModels.rooms }
                  if (choice) rooms[roomKey(target)] = choice
                  else delete rooms[roomKey(target)]
                  return { ...current, chatModels: { ...current.chatModels, rooms } }
                }
                if (!choice && !profilesFor(current, target).group?.model) return current
                const { platform, botId, id: groupId } = target
                const model = choice ? choice.provider + '::' + choice.model : ''
                return editBinding(current, { platform, botId, groupId }, { model }, botId + ' · ' + groupId)
              })
            },
          },
        ),
      },
      ask: (options) => askModel(ctx.harness, {
        cfg: ctx.root.config,
        ...options,
        signal: options.signal ? AbortSignal.any([ctx.signal, options.signal]) : ctx.signal,
      }),
      log: ctx.logger,
    }),
  )
}
