// 内置模块：视频理解（基础能力，供其他模块复用）。
// 整段理解使用看视频模型，抽帧使用 DSH 识图模型，转写使用 DSH 语音输入。
// 提供 understand/supports/estimate/status，内置路由降级与磁盘缓存。
//
// 其他模块用法：
//   const vu = api.use('video-understand')
//   const r = await vu.understand('BV1xx411c7mD')            // 或本地路径 / URL / { messageId }
//   vu.supports(input) / await vu.estimate(input) / vu.status()

import { createEngine } from './engine.js'
import { createCache } from './cache.js'

export default {
  id: 'video-understand',
  name: '视频理解',
  version: '1.0.0',
  platforms: ['*'],
  description: '使用 DSH 已配置的线路理解整段视频，或提取字幕、转写语音、抽帧识图。整段视频可能按时长计费，可设置上限。',
  files: ['modules/video-understand/engine.js', 'modules/video-understand/channels.js', 'modules/video-understand/cache.js'],
  defaults: {
    enabled: true, // 基础模块默认开：只在被调用时工作，不主动做任何事
    nativeEnabled: false, // 整段视频可能按时长计费，需要显式开启
    maxDurationSec: 7200, // 输入时长上限（秒），超过直接拒绝，不产生任何费用
    maxSizeMB: 1024, // 本地文件大小上限（MB）
    preferSubtitle: true, // 优先走 B站字幕（零模型开销）
    preferAsr: true, // 无字幕时走 ASR
    autoVisual: true, // 一个字都没拿到时，自动抽帧兜底
    visualKeywords: '', // 标题/作者命中这些关键词时自动抽帧，逗号分隔，如：开箱,评测,纯画面
    visualPrompt: '', // 自定义画面描述提示词，留空用内置
    visualMaxTokens: 1000,
    asrLanguage: '', // 可选语言提示（如 zh），留空自动
    frameCount: 6, // 抽帧数（1~12，与 src/bili/vision.js 同参数）
    frameWidth: 512, // 帧宽
    cacheEnabled: true, // 结果缓存：命中免重复付费
    cacheTtlHours: 168, // 缓存有效期（小时），7 天
    cacheMaxEntries: 200, // 缓存条数上限，超出淘汰最旧
  },
  settings: [
    { key: 'enabled', label: '启用视频理解', type: 'switch', hint: '基础模块：只在被其他模块或 HTTP 调用时工作' },
    { key: 'nativeEnabled', label: '启用整段视频理解', type: 'switch', hint: '使用模型面板选定的看视频模型，可能按视频时长计费' },
    { key: 'maxDurationSec', label: '时长上限（秒）', type: 'number', min: 0, max: 86400, hint: '超过直接拒绝，不产生任何费用；0 = 不限' },
    { key: 'maxSizeMB', label: '本地文件上限（MB）', type: 'number', min: 0, max: 102400 },
    { key: 'preferSubtitle', label: '优先字幕', type: 'switch', hint: 'B站视频先拉字幕，零模型开销' },
    { key: 'preferAsr', label: '无字幕时转写语音', type: 'switch' },
    { key: 'autoVisual', label: '无文字时抽帧兜底', type: 'switch', hint: '字幕和 ASR 都没拿到文字时，自动抽帧让视觉模型看' },
    { key: 'visualKeywords', label: '自动抽帧关键词', type: 'textarea', placeholder: '开箱,评测', hint: '标题/作者命中时自动抽帧（即使有字幕），逗号分隔' },
    { key: 'visualPrompt', label: '画面描述提示词', type: 'textarea', placeholder: '留空用内置提示词' },
    { key: 'visualMaxTokens', label: '描述最大 token', type: 'number', min: 100, max: 8000 },
    { key: 'asrLanguage', label: '识别语言提示', type: 'text', placeholder: '如 zh，留空自动' },
    { key: 'frameCount', label: '抽帧数', type: 'number', min: 1, max: 12 },
    { key: 'frameWidth', label: '帧宽（像素）', type: 'number', min: 128, max: 1920 },
    { key: 'cacheEnabled', label: '结果缓存', type: 'switch', hint: '同一视频同样参数直接返回上次结果，不重复付费' },
    { key: 'cacheTtlHours', label: '缓存有效期（小时）', type: 'number', min: 1, max: 8760 },
    { key: 'cacheMaxEntries', label: '缓存条数上限', type: 'number', min: 10, max: 10000, hint: '超出淘汰最旧' },
  ],
  setup(api) {
    const cache = createCache({ dir: api.dataDir('cache'), log: (m) => api.log.warn(m) })
    const engine = createEngine({ api, dsh: api.dsh, log: (m) => api.log.info(m), cache })
    // 注意：缓存是磁盘持久化的，插件停止时不清空，跨重启命中

    // 面板/其他模块可查状态、清缓存（内置模块路由前缀为空 → /aurabot/api/video-understand/...）
    api.route('/video-understand/status', () => ({ ok: true, status: engine.status() }), { access: 'panel' })
    api.route('/video-understand/clear-cache', (req) => {
      if (String(req?.method || '').toUpperCase() !== 'POST') return { ok: false, message: '清空缓存需要 POST 请求' }
      return engine.clearCache()
    }, { access: 'panel' })

    return engine
  },
}
