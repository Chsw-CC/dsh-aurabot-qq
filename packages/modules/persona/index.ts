import { boundPersona } from '../../../src/persona/bindings.ts'
import {
  currentPersona,
  personaNow,
  readPersona,
  savePersona,
} from '../../../src/persona/personas.ts'
import { defineTool } from '../../../src/tools/index.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'

import type { PersonaService } from '../../../src/types/plugin/services.ts'
export type { PersonaService }

const MAX_INTEREST_TOPICS = 60
const MAX_TOPIC_LENGTH = 24

function cleanTopics(raw: unknown): string[] {
  const items = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,，\r\n]+/) : []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of items) {
    const topic = String(item ?? '')
      .trim()
      .slice(0, MAX_TOPIC_LENGTH)
    if (!topic || seen.has(topic)) continue
    seen.add(topic)
    out.push(topic)
    if (out.length >= MAX_INTEREST_TOPICS) break
  }
  return out
}

export const name = '人格'
export const usage = '选择或编辑人格卡，设置机器人在对话中使用的名字和人格内容。'
export const botScoped = false
export function apply(ctx: PluginContext) {
  const service: PersonaService = {
    current(target) {
      const config = ctx.root.config
      const card = currentPersona(target ? boundPersona(config, target) : personaNow(config))
      return card
        ? { id: card.id, name: card.name, body: card.body }
        : { id: '', name: 'AuraBot', body: '' }
    },
  }
  ctx.tool(
    (where) => {
      if (!['private', 'group'].includes(where.target?.type || '')) return []
      return [
        defineTool({
          name: 'persona_edit_interests',
          description:
            '查看或修改当前人格卡中「感兴趣的话题（interests）」列表，用于群聊主动接话与话题偏好持久化。支持 get 查看、add 追加、remove 移除、set 整表替换。',
          properties: {
            action: {
              type: 'string',
              enum: ['get', 'add', 'remove', 'set'],
              description:
                '操作类型：get 查看当前话题 / add 追加新话题 / remove 移除指定话题 / set 替换全部话题',
            },
            topics: {
              type: 'array',
              items: { type: 'string' },
              description:
                '话题关键词列表（add/remove/set 时必填，每项建议简短如 2~8 字，最多保留 60 项）',
            },
          },
          required: ['action'],
          execute: async ({ action, topics }) => {
            const config = ctx.root.config
            const personaId = where.target ? boundPersona(config, where.target) : personaNow(config)
            const active = currentPersona(personaId)
            if (!active) return { ok: false, message: '未找到当前可用的人格卡' }
            const card = readPersona(active.id)
            if (!card) return { ok: false, message: `人格卡 ${active.id} 不存在` }
            const current = cleanTopics(card.interests || [])
            const op = String(action || '')
              .trim()
              .toLowerCase()
            if (op === 'get') {
              return {
                ok: true,
                personaId: card.id,
                personaName: card.name,
                interests: current,
                changed: false,
                message: current.length
                  ? `人格「${card.name}」当前感兴趣的话题（${current.length} 项）：${current.join('、')}`
                  : `人格「${card.name}」当前尚未设置感兴趣的话题`,
              }
            }
            const incoming = cleanTopics(topics)
            if (!incoming.length && op !== 'set') {
              return { ok: false, message: '请提供至少一个有效话题关键词' }
            }
            let next = current
            if (op === 'add') {
              next = cleanTopics([...current, ...incoming])
            } else if (op === 'remove') {
              const drop = new Set(incoming.map((item) => item.toLowerCase()))
              next = current.filter((item) => !drop.has(item.toLowerCase()))
            } else if (op === 'set') {
              next = incoming
            } else {
              return { ok: false, message: `不支持的操作类型：${op}` }
            }
            const changed = JSON.stringify(next) !== JSON.stringify(current)
            if (changed) {
              savePersona(card.id, {
                name: card.name,
                description: card.description,
                tags: card.tags,
                wakeWords: card.wakeWords,
                interests: next,
                referenceImages: card.referenceImages,
                minRelevance: card.minRelevance,
                minRecentMessages: card.minRecentMessages,
                activeWindowSec: card.activeWindowSec,
                body: card.body,
              })
            }
            return {
              ok: true,
              personaId: card.id,
              personaName: card.name,
              interests: next,
              changed,
              message: changed
                ? `已更新人格「${card.name}」的感兴趣话题（共 ${next.length} 项）：${next.join('、') || '无'}`
                : `人格「${card.name}」的感兴趣话题没有变化（共 ${next.length} 项）`,
            }
          },
        }),
      ]
    },
    ['persona_edit_interests'],
  )
  ctx.provide('persona', service)
  return service
}
