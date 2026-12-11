import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { Schema } from '../../sdk/index.ts'
import { askModel } from '../../../src/core/llm/index.ts'
import { defaultTone, toneLevels, toneSettings } from './settings.ts'
import { tonePrompt } from './tone/draft.ts'
import { createStyleReviewer, resolvePersonaBrief } from './reviewer.ts'

export const name = '输出风格控制'
export const tab = 'output-style'
export const description = '生成回复时按人格调整口吻，管理账号的主动推送策略。'
export const usage =
  '口语强度和语气修饰在主模型组织回复时生效。每个气泡尽量表达完整意思；对方要求澄清时，结合已发原话直接解释。'
export const config = Schema.object({
  toneEnabled: Schema.boolean().default(defaultTone.toneEnabled).title('去掉模型的人机味'),
  strength: Schema.union([...toneLevels])
    .default(defaultTone.strength)
    .title('口语强度'),
  grammar: Schema.boolean().default(defaultTone.grammar).title('修正草稿语病'),
  marks: Schema.union(['off', ...toneLevels])
    .default(defaultTone.marks)
    .title('语气修饰'),
})

const DEMO_TOPICS = [
  '今天下班好累，晚上吃什么好？',
  '周末去公园散步还是在家打游戏比较好？',
  '最近老是熬夜睡不着怎么办？',
  '刚买了个新耳机感觉有点夹头，要退吗？',
  '朋友临时放我鸽子了，有点郁闷。',
  '下雨天不想出门但又想喝奶茶。',
  '明天要早起赶高铁，怕起不来。',
  '想学一门新技能但不知道从哪开始。',
  '猫半夜一直在跑酷把我吵醒了。',
  '纠结要不要把手机壳换成透明的。',
]

export function apply(ctx: PluginContext) {
  const settingsFor = (bot?: { platform?: string; botId?: string; id?: string }) =>
    toneSettings(bot && typeof ctx.configForBot === 'function' ? ctx.configForBot(bot) : ctx.config)
  const styleFor = (bot) => tonePrompt(settingsFor(bot))
  ctx.provide?.('conversation-style', { prompt: styleFor })
  const inChat = (where: { target?: { type: string } }) =>
    ['private', 'group', 'channel'].includes(where.target?.type)
  const reviewer = createStyleReviewer({
    logger: ctx.logger,
    ask: (options) =>
      askModel(ctx.harness, {
        cfg: ctx.root?.config,
        module: 'output-style',
        usageTask: 'output-style-review',
        system: options.system,
        text: options.text,
        history: options.history,
        sessionId: options.sessionId,
        maxTokens: options.maxTokens,
        temperature: options.temperature,
      }),
  })

  ctx.on('dispose', () => reviewer.clear())
  ;(ctx.reminder?.add ?? ctx.prompt)((where) => (inChat(where) ? styleFor(where.target) : ''))

  ctx.server.post(
    '/output-style/live-demo',
    async (req) => {
      const body = ((await ctx.server.body?.(req).catch(() => ({}))) || {}) as Record<
        string,
        unknown
      >
      const demoSettings = toneSettings({ ...ctx.config, ...body, toneEnabled: true })
      const previous = typeof body.previous === 'string' ? body.previous : ''
      const candidates = DEMO_TOPICS.filter((item) => item !== previous)
      const topic = candidates[Math.floor(Math.random() * candidates.length)] || DEMO_TOPICS[0]
      const persona = resolvePersonaBrief(ctx.root?.config as Record<string, any> | undefined)
      try {
        const roboticRaw = String(
          (await askModel(ctx.harness, {
            cfg: ctx.root.config,
            module: 'output-style',
            system:
              '你正在为「去人机味对比演示」生成一段反面示例。请针对用户话题写 2 到 4 句典型的「AI 客服/人机味很重」的中文回复（可带「非常理解」「首先/其次/总的来说」「希望以上建议对你有帮助」等模板化措辞）。仅输出回复正文，不要加标题、引号或解释，80~140字。',
            text: `话题：${topic}`,
            maxTokens: 320,
          })) || '',
        ).trim()
        if (!roboticRaw)
          return { ok: false, message: '主模型未返回示例内容，请确认聊天模型已配置可用。' }
        const reviewed = await reviewer.review({
          key: 'live-demo',
          persona,
          text: roboticRaw,
          settings: demoSettings,
          ephemeral: true,
        })
        let rewritten = reviewed.text
        if (!reviewed.changed || rewritten.trim() === roboticRaw.trim()) {
          const llmRewritten = String(
            (await askModel(ctx.harness, {
              cfg: ctx.root.config,
              module: 'output-style',
              system: `${tonePrompt(demoSettings)}\n当前人格「${persona.name}」简述：${persona.summary}\n请把下面这段带人机味的回复改写成符合该人格的自然闲聊口吻，保留核心意思，直接输出改写后的正文。`,
              text: roboticRaw,
              maxTokens: 320,
            })) || '',
          ).trim()
          if (llmRewritten) rewritten = llmRewritten
        }
        return {
          ok: true,
          topic,
          personaName: persona.name,
          personaSummary: persona.summary,
          original: roboticRaw,
          rewritten,
        }
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : '生成对比示例失败' }
      }
    },
    { access: 'panel' },
  )
}
