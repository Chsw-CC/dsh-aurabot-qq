import { Schema, schemaToSettings } from '../../../src/core/config/shape/schema.ts'

export const providerSettings = schemaToSettings(
  Schema.object({
    provider: Schema.dynamic('imagegen.providers', {}).title('生图服务'),
  }),
)
export const modelSettings = schemaToSettings(
  Schema.object({
    model: Schema.dynamic('imagegen.models', {
      refresh: '获取模型',
      dependencies: ['provider', 'baseUrl', 'apiKey', 'apiKeySet'],
      allowCustom: true,
    })
      .title('模型')
      .description('可获取模型后搜索选择，也可以直接输入模型 ID。'),
  }),
)

export const SHAPE_SIZE = {
  square: '1024x1024',
  portrait: '1024x1536',
  landscape: '1536x1024',
  wide: '1536x864',
}

export const SIZE_OPTIONS = [
  '512x512',
  '768x1024',
  '1024x768',
  '1024x1024',
  '1024x1536',
  '1536x1024',
  '1536x864',
  '2048x2048',
  '4096x4096',
]

export function normalizeRequestedSize(value) {
  const s = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[×*]/g, 'x')
    .replace(/\s+/g, '')
  const m = /^(\d{3,5})x(\d{3,5})$/.exec(s)
  return m ? `${m[1]}x${m[2]}` : ''
}

export function pickShape(shape, config) {
  if (Object.hasOwn(SHAPE_SIZE, shape)) return shape
  return Object.hasOwn(SHAPE_SIZE, config.shape) ? config.shape : 'her'
}

export function imageSizeFor(shape, config) {
  return SHAPE_SIZE[pickShape(shape, config)] || config.size
}
