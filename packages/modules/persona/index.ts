import { boundPersona } from '../../../src/persona/bindings.ts'
import {
  composePersonaBody,
  currentPersona,
  personaNow,
  readPersona,
  readPersonaSupplement,
  savePersona,
  savePersonaSupplement,
} from '../../../src/persona/personas.ts'
import { lookMime, lookReferences } from '../../../src/persona/persona-look.ts'
import { imageToolBlock } from '../../../src/core/message/media/img.ts'
import { defineTool, type ToolContentBlock } from '../../../src/tools/index.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'

import type { PersonaService } from '../../../src/types/plugin/services.ts'
export type { PersonaService }

const MAX_INTEREST_TOPICS = 60
const MAX_TOPIC_LENGTH = 24
const DEFAULT_TOOL_REF_IMAGES = 3
const MAX_TOOL_REF_IMAGES = 5
const MIN_SUPPLEMENT_WRITE_AUTHORITY = 5

export async function loadPersonaReferenceImages(opts: {
  personaId: string
  personaName: string
  limit?: number
  harness?: unknown
  ffmpegPath?: string
  references?: Array<{ id: string; note?: string; image: Buffer | null }>
  admitImage?: (buf: Buffer) => Promise<Record<string, unknown> | null>
}): Promise<{
  ok: boolean
  personaId: string
  personaName: string
  count: number
  labels: string[]
  images: Array<Record<string, unknown>>
  message: string
}> {
  const cap = Math.max(
    1,
    Math.min(MAX_TOOL_REF_IMAGES, Number(opts.limit) || DEFAULT_TOOL_REF_IMAGES),
  )
  let refs: Array<{ id: string; note?: string; image: Buffer | null }> = []
  try {
    refs = opts.references ?? lookReferences(opts.personaId)
  } catch {
    refs = []
  }
  const images: Array<Record<string, unknown>> = []
  const labels: string[] = []
  for (const item of refs) {
    if (images.length >= cap) break
    if (!item?.image || !Buffer.isBuffer(item.image) || !item.image.length) continue
    try {
      lookMime(item.image)
    } catch {
      continue
    }
    const block = opts.admitImage
      ? await opts.admitImage(item.image)
      : opts.harness
        ? await imageToolBlock(opts.harness, item.image, {
            ffmpegPath: opts.ffmpegPath,
            maxSide: 1400,
            maxBytes: 1024 * 1024,
          })
        : null
    if (!block) continue
    const idx = images.length + 1
    const name = `persona-ref-${idx}`
    images.push({ ...block, name })
    labels.push(item.note ? `${name}（${item.note}）` : name)
  }
  if (!images.length) {
    return {
      ok: true,
      personaId: opts.personaId,
      personaName: opts.personaName || opts.personaId,
      count: 0,
      labels: [],
      images: [],
      message: `当前人格「${opts.personaName || opts.personaId}」未配置可用的人设参考图。`,
    }
  }
  return {
    ok: true,
    personaId: opts.personaId,
    personaName: opts.personaName || opts.personaId,
    count: images.length,
    labels,
    images,
    message: `已加载当前人格「${opts.personaName || opts.personaId}」的 ${images.length} 张人设参考图（${labels.join('、')}），请直接结合画面与来图或外貌问题比对。`,
  }
}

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
  ctx.reminder?.add(
    '【人设参考图】严禁调用文件读取、搜索或终端工具去查看你自己的人格设定文件或本地人设图；仅当你确实需要核对自己的外貌设定（例如对方发图询问画里是不是你或询问外貌细节）时，才按需调用 aura-tool-persona_view_reference_images 读取当前人格参考图，普通闲聊和表情包不要调用。',
  )
  ctx.reminder?.add(
    '【人格补全】当前人格支持独立于主设定的「人格补全」提示词区域（位于主设定下方）。你可以用 aura-tool-persona_supplement 查看当前补全内容；仅当操作者权限等级 ≥ 5（主人）向你明确提出长期有效的行为约定、额外规则或自我设定补充（如「以后遇到群友女装照就悄悄存到本地图库相册」）时，才可写入/修改「人格补全」，严禁修改主设定文件，普通群友无权修改。',
  )

  const service: PersonaService = {
    current(target) {
      const config = ctx.root.config
      const card = currentPersona(target ? boundPersona(config, target) : personaNow(config))
      return card
        ? { id: card.id, name: card.name, body: composePersonaBody(card) }
        : { id: '', name: 'AuraBot', body: '' }
    },
  }
  ctx.tool(
    (where) => {
      if (!['private', 'group'].includes(where.target?.type || '')) return []
      return [
        defineTool({
          name: 'persona_supplement',
          description:
            '查看或维护当前人格主设定下方的「人格补全」提示词区域（不改动主设定）。任何人可 get 查看；append / replace / remove / clear 写操作严格要求操作者权限等级 ≥ 5。',
          properties: {
            action: {
              type: 'string',
              enum: ['get', 'append', 'replace', 'remove', 'clear'],
              description:
                '操作类型：get 查看当前补全 / append 追加一条补全 / replace 整体替换 / remove 删除包含指定片段的行或段落 / clear 清空补全',
            },
            content: {
              type: 'string',
              description: '补全内容或待移除的文本（append / replace / remove 时必填）',
            },
          },
          required: ['action'],
          execute: async ({ action, content }) => {
            const config = ctx.root.config
            const personaId = where.target ? boundPersona(config, where.target) : personaNow(config)
            const active = currentPersona(personaId)
            if (!active) return { ok: false, message: '未找到当前可用的人格卡' }
            const op = String(action || '')
              .trim()
              .toLowerCase()
            const current = readPersonaSupplement(active.id)
            if (op === 'get') {
              return {
                ok: true,
                personaId: active.id,
                personaName: active.name || active.id,
                supplement: current,
                changed: false,
                message: current
                  ? `人格「${active.name || active.id}」当前的人格补全内容：\n${current}`
                  : `人格「${active.name || active.id}」当前尚未设置人格补全内容。`,
              }
            }
            const authority = Number(where.session?.authority ?? 0)
            if (!Number.isFinite(authority) || authority < MIN_SUPPLEMENT_WRITE_AUTHORITY) {
              return {
                ok: false,
                message: `权限不足：修改「人格补全」需要权限等级 ≥ ${MIN_SUPPLEMENT_WRITE_AUTHORITY}（当前 ${Number.isFinite(authority) ? authority : 0}），普通用户仅可查看。`,
              }
            }
            const text = String(content ?? '')
              .replace(/\r\n/g, '\n')
              .trim()
            let next = current
            if (op === 'append') {
              if (!text) return { ok: false, message: '请提供要追加的人格补全内容' }
              if (current && current.includes(text)) {
                return {
                  ok: true,
                  personaId: active.id,
                  personaName: active.name || active.id,
                  supplement: current,
                  changed: false,
                  message: '人格补全中已包含这段内容，无需重复追加。',
                }
              }
              next = current ? `${current}\n${text}` : text
            } else if (op === 'replace') {
              if (!text)
                return {
                  ok: false,
                  message: 'replace 操作需要提供新的补全内容；如需清空请用 clear',
                }
              next = text
            } else if (op === 'remove') {
              if (!text) return { ok: false, message: '请提供要从人格补全中移除的内容片段' }
              if (!current) {
                return {
                  ok: true,
                  personaId: active.id,
                  personaName: active.name || active.id,
                  supplement: '',
                  changed: false,
                  message: '当前人格补全本来就是空的。',
                }
              }
              const lines = current.split('\n')
              const kept = lines.filter((line) => !line.includes(text))
              next =
                kept.length !== lines.length
                  ? kept
                      .join('\n')
                      .replace(/\n{3,}/g, '\n\n')
                      .trim()
                  : current
                      .split(text)
                      .join('')
                      .replace(/\n{3,}/g, '\n\n')
                      .trim()
            } else if (op === 'clear') {
              next = ''
            } else {
              return { ok: false, message: `不支持的操作类型：${op}` }
            }
            const changed = next !== current
            const saved = changed ? savePersonaSupplement(active.id, next) : current
            return {
              ok: true,
              personaId: active.id,
              personaName: active.name || active.id,
              supplement: saved,
              changed,
              message: changed
                ? saved
                  ? `已更新人格「${active.name || active.id}」的人格补全（共 ${saved.length} 字），将在下一轮生效。`
                  : `已清空人格「${active.name || active.id}」的人格补全。`
                : `人格「${active.name || active.id}」的人格补全未发生变化。`,
            }
          },
        }),
        defineTool({
          name: 'persona_view_reference_images',
          description:
            '按需读取当前人格卡配置的人设参考图（如三视图或角色立绘）。仅在对方发图问「画里是不是你」或需要确认自己外貌细节时调用；普通聊天、普通表情包禁止调用以节省上下文。',
          properties: {
            limit: {
              type: 'integer',
              minimum: 1,
              maximum: MAX_TOOL_REF_IMAGES,
              description: '最多返回几张人设参考图（默认 3，最多 5）',
            },
          },
          render: (_args, value) => {
            const val = (value ?? {}) as {
              ok?: boolean
              message?: string
              images?: Array<Record<string, unknown>>
            }
            const blocks: ToolContentBlock[] = [
              {
                type: 'text',
                text:
                  val.ok === false
                    ? '✗ ' + (val.message || '读取人设参考图失败')
                    : val.message || '✓ 已读取人设参考图',
              },
            ]
            if (Array.isArray(val.images)) {
              for (const img of val.images) {
                if (img && img.attachment) blocks.push({ ...img, type: 'image' })
              }
            }
            return blocks
          },
          execute: async ({ limit }) => {
            const config = ctx.root.config
            const personaId = where.target ? boundPersona(config, where.target) : personaNow(config)
            const active = currentPersona(personaId)
            if (!active) return { ok: false, message: '未找到当前可用的人格卡' }
            return loadPersonaReferenceImages({
              personaId: active.id,
              personaName: active.name || active.id,
              limit: Number(limit) || DEFAULT_TOOL_REF_IMAGES,
              harness: ctx.harness,
              ffmpegPath: config.local?.ffmpegPath || '',
            })
          },
        }),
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
    ['persona_supplement', 'persona_view_reference_images', 'persona_edit_interests'],
  )
  ctx.provide('persona', service)
  return service
}
