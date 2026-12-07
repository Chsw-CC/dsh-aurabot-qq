import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { Schema } from '../../sdk/index.ts'
import { defineTool, str } from '../../../src/tools/index.ts'
import { askModel } from '../../../src/core/llm/index.ts'
import { defaultTone, toneLevels, toneSettings } from './settings.ts'
import { maxDraftLength, rewriteDraft, tonePrompt } from './tone/draft.ts'
import { assess, render } from './tone/judge.ts'
import { scan as scanGrammar } from './tone/grammar.ts'

export const name = '输出风格控制'
export const tab = 'output-style'
export const description = '管理聊天语气和所有账号的插件主动推送策略。'
export const usage = '在 **去掉模型的人机味** 中调整闲聊语气，点击「现在就修改一版」实时生成人机口吻与优化结果对比。插件主动推送策略对所有账号生效。'
export const config = Schema.object({
  toneEnabled: Schema.boolean().default(defaultTone.toneEnabled).title('去掉模型的人机味'),
  strength: Schema.union([...toneLevels]).default(defaultTone.strength).title('口语强度'),
  seed: Schema.number().step(1).default(defaultTone.seed).title('随机种子'),
  grammar: Schema.boolean().default(defaultTone.grammar).title('修正草稿语病'),
  marks: Schema.union(['off', ...toneLevels]).default(defaultTone.marks).title('语气修饰'),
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
  const settings = () => toneSettings(ctx.config)
  const inChat = (where: { target?: { type: string } }) => ['private', 'group'].includes(where.target?.type)
  ctx.prompt(where => inChat(where) ? tonePrompt(settings()) : '')
  ctx.tool(where => {
    if (!inChat(where) || !settings().toneEnabled) return []
    const tool = (name: string, description: string, run: (text: string) => string) => defineTool({
      name, description, properties: { text: str('要检查的中文闲聊草稿') }, required: ['text'],
      execute: ({ text }) => {
        if (!settings().toneEnabled) return { ok: false, message: '聊天语气功能已关闭' }
        if (typeof text !== 'string' || !text.trim() || text.length > maxDraftLength)
          return { ok: false, message: `请输入 1 到 ${maxDraftLength} 字的草稿` }
        return { ok: true, message: run(text) }
      },
    })
    return [
      tool('fish_tone', '按当前口语设置润色中文闲聊草稿，返回候选文字供核对。', text => rewriteDraft(text, settings())),
      tool('fish_judge', '检查草稿中密集的模板句式，返回具体位置及改写建议。', text => render(assess(text))),
      tool('fish_grammar', '标出草稿中的常见中文语病并说明原因。', text => scanGrammar(text).slice(0, 12).map(hit => `第 ${hit.start + 1} 字「${hit.text}」：${hit.note}`).join('\n') || '未发现匹配的语病。'),
    ]
  }, () => (settings().toneEnabled ? ['fish_tone', 'fish_judge', 'fish_grammar'] : []))
  ctx.server.post('/output-style/live-demo', async req => {
    const body = (await ctx.server.body?.(req).catch(() => ({})) || {}) as Record<string, unknown>
    const demoSettings = toneSettings({ ...ctx.config, ...body, toneEnabled: true })
    const previous = typeof body.previous === 'string' ? body.previous : ''
    const candidates = DEMO_TOPICS.filter(item => item !== previous)
    const topic = candidates[Math.floor(Math.random() * candidates.length)] || DEMO_TOPICS[0]
    try {
      const roboticRaw = String(await askModel(ctx.harness, {
        cfg: ctx.root.config,
        module: 'output-style',
        system: '你正在为「去人机味对比演示」生成一段反面示例。请针对用户话题写 2 到 4 句典型的「AI 客服/人机味很重」的中文回复（可带「非常理解」「首先/其次/总的来说」「希望以上建议对你有帮助」等模板化措辞）。仅输出回复正文，不要加标题、引号或解释，80~140字。',
        text: `话题：${topic}`,
        maxTokens: 320,
      }) || '').trim()
      if (!roboticRaw) return { ok: false, message: '主模型未返回示例内容，请确认聊天模型已配置可用。' }
      let rewritten = rewriteDraft(roboticRaw, demoSettings)
      if (rewritten.trim() === roboticRaw.trim()) {
        const llmRewritten = String(await askModel(ctx.harness, {
          cfg: ctx.root.config,
          module: 'output-style',
          system: `${tonePrompt(demoSettings)}\n请把下面这段带人机味的回复改写成自然真实的中文朋友闲聊口吻，保留核心意思，直接输出改写后的正文。`,
          text: roboticRaw,
          maxTokens: 320,
        }) || '').trim()
        if (llmRewritten) rewritten = rewriteDraft(llmRewritten, demoSettings)
      }
      return { ok: true, topic, original: roboticRaw, rewritten }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : '生成对比示例失败' }
    }
  }, { access: 'panel' })
}
