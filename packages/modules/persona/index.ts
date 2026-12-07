import { boundPersona } from '../../../src/persona/bindings.ts'
import { currentPersona, personaNow } from '../../../src/persona/personas.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'

import type { PersonaService } from '../../../src/types/plugin/services.ts'
export type { PersonaService }

export const name = '人格'
export const usage = '选择或编辑人格卡，设置机器人在对话中使用的名字和人格内容。'
export const botScoped = false
export function apply(ctx: PluginContext) {
  const service: PersonaService = {
    current(target) {
      const config = ctx.root.config
      const card = currentPersona(target ? boundPersona(config, target) : personaNow(config))
      return card ? { id: card.id, name: card.name, body: card.body } : { id: '', name: 'AuraBot', body: '' }
    },
  }
  ctx.provide('persona', service)
  return service
}
