import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import { Schema } from '../../sdk/index.ts'
import { defineTool, str } from '../../../src/tools/index.ts'
import { defaultTone, toneLevels, toneSettings } from './settings.ts'
import { maxDraftLength, rewriteDraft, tonePrompt } from './tone/draft.ts'
import { assess, render } from './tone/judge.ts'
import { scan as scanGrammar } from './tone/grammar.ts'
import { registerMemeWiki } from './meme-wiki.ts'

export const name = '输出风格控制'
export const tab = 'output-style'
export const description = '管理聊天语气、梗知识库和所有账号的插件主动推送策略。'
export const usage = '在 **去掉模型的人机味** 中调整闲聊语气并预览草稿。开启 **添加梗知识库** 后，模型可以按需查梗。插件主动推送策略对所有账号生效。'
export const config = Schema.object({
  toneEnabled: Schema.boolean().default(defaultTone.toneEnabled).title('去掉模型的人机味'),
  strength: Schema.union([...toneLevels]).default(defaultTone.strength).title('口语强度'),
  seed: Schema.number().step(1).default(defaultTone.seed).title('随机种子'),
  grammar: Schema.boolean().default(defaultTone.grammar).title('修正草稿语病'),
  marks: Schema.union(['off', ...toneLevels]).default(defaultTone.marks).title('语气修饰'),
  memeWikiEnabled: Schema.boolean().default(false).title('添加梗知识库'),
})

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
  })
  registerMemeWiki(ctx, () => ctx.config.memeWikiEnabled === true)
}
