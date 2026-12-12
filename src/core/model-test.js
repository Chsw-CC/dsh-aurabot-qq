import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { askModel } from './llm.js'
import { redact } from './redact.js'
import { describeVideo, videoRouteOf } from './video-models.js'

const IMAGE = new URL('../../assets/model-test.png', import.meta.url)
const VIDEO = fileURLToPath(new URL('../../assets/model-test.mp4', import.meta.url))
const IMAGE_PROMPT = '看图片正中央的数字。请只回答画面里显示的四位数字。'
const VIDEO_PROMPT = '观看视频，读出开头画面和结尾画面中央各自显示的四位数字。请按开头、结尾的顺序回答，用空格隔开两组数字。'

export async function testModelMedia(dsh, body) {
  const { provider, model, media } = body || {}
  if (typeof provider !== 'string' || !provider.trim() || provider.length > 120 ||
      typeof model !== 'string' || !model.trim() || model.length > 200 ||
      (media !== 'image' && media !== 'video')) {
    return { ok: false, message: '请选择 DSH 模型和要测试的输入类型' }
  }

  const target = { provider, model }
  const started = Date.now()
  const signal = AbortSignal.timeout(60_000)
  try {
    let text, expected
    if (media === 'image') {
      const llm = dsh.llm || dsh.get('llm')
      const available = llm?.listProviders?.().some((p) => (typeof p === 'string' ? p : p.provider || p.id || p.name) === provider)
      const models = available ? await llm.listModels(provider) : []
      if (!models?.some((entry) => (entry.id || entry.model) === model)) throw new Error('DSH 中找不到该模型')
      const image = await readFile(IMAGE, { signal })
      text = await askModel(dsh, {
        model: target, text: IMAGE_PROMPT,
        images: [{ data: image.toString('base64'), mediaType: 'image/png' }],
        module: 'model-ping', maxTokens: 800, signal,
      })
      expected = '4729'
    } else {
      const route = await videoRouteOf(dsh, target)
      if (!route) throw new Error('这条 DSH 线路无法提交整段视频')
      const result = await describeVideo(dsh, route, { localPath: VIDEO, prompt: VIDEO_PROMPT, module: 'model-ping', signal })
      text = result.text
      expected = '6842 3057'
    }

    const numbers = text.normalize('NFKC').match(/\d+/g)?.join(' ')
    const ok = numbers === expected
    return { ok, ms: Date.now() - started, expected, answer: redact(text).slice(0, 160),
      ...(ok ? {} : { message: text ? '画面数字校验未通过' : '模型没有返回回答' }) }
  } catch (error) {
    const message = signal.aborted ? '模型测试超时' : redact(error?.message || error).slice(0, 180)
    return { ok: false, ms: Date.now() - started, message }
  }
}
