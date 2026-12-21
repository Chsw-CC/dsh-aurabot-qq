export interface JsonSchemaProp {
  type?: 'string' | 'integer' | 'number' | 'boolean' | 'array' | 'object'
  description?: string
  items?: JsonSchemaProp
  enum?: string[]
  [key: string]: unknown
}

export type ToolArgs = Record<string, unknown>

export type ToolExec = unknown

export interface ToolContentBlock {
  type: string
  text?: string
  [key: string]: unknown
}

export type ToolResult = unknown

interface RenderedValue {
  ok?: boolean
  message?: string
}

export interface DefineToolOptions {
  summary?: string
  always?: boolean
  outputSchema?: Record<string, unknown>
  name: string
  description: string
  properties?: Record<string, JsonSchemaProp>
  required?: string[]
  execute: (args: ToolArgs, exec?: ToolExec) => ToolResult | Promise<ToolResult>
  render?: (args: ToolArgs, value: ToolResult) => ToolContentBlock[]

  slow?: string
}

export const AURA_TOOL_PREFIX = 'aura-tool-'

export function withAuraToolPrefix(name: string): string {
  const clean = String(name || '').trim()
  if (!clean) return ''
  return clean.startsWith(AURA_TOOL_PREFIX) ? clean : AURA_TOOL_PREFIX + clean
}

export function stripAuraToolPrefix(name: string): string {
  const clean = String(name || '').trim()
  return clean.startsWith(AURA_TOOL_PREFIX) ? clean.slice(AURA_TOOL_PREFIX.length) : clean
}

export function toolResultSchema(fields: Record<string, JsonSchemaProp> = {}) {
  return {
    type: 'object',
    additionalProperties: true,
    properties: {
      ok: { type: 'boolean', description: '是否执行成功' },
      message: { type: 'string', description: '结果说明或失败原因' },
      ...fields,
    },
  }
}

const RESULT_FALLBACK_MAX_CHARS = 4000

function clipResultText(text: string): string {
  return text.length > RESULT_FALLBACK_MAX_CHARS
    ? text.slice(0, RESULT_FALLBACK_MAX_CHARS) + `…（已截断，原文共 ${text.length} 字符）`
    : text
}

// 成功结果没带 message 时，紧凑展示 ok 之外的数据字段。
// town-fish 这类社区模块把结果放在 actor/tools/data 等字段，旧默认渲染只读
// message，整包结果会被塌成一个 ✓，模型读不到任何内容，也无法区分空成功。
function fallbackResultText(value: ToolResult): string {
  if (typeof value === 'string') return value.trim() ? clipResultText(value) : '✓'
  if (!value || typeof value !== 'object') return '✓'
  const rest = Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(([key]) => key !== 'ok'),
  )
  if (!Object.keys(rest).length) return '✓'
  return clipResultText(JSON.stringify(rest))
}

export interface ToolDefinition {
  summary?: string
  always?: boolean
  name: string
  description: string
  slow?: string
  parameters: {
    type: 'object'
    properties: Record<string, JsonSchemaProp>
    required: string[]
    additionalProperties: false
  }
  output: {
    schema: Record<string, unknown>
    render: (args: ToolArgs, value: ToolResult) => ToolContentBlock[]
  }
  execute: (args?: ToolArgs, exec?: ToolExec) => Promise<ToolResult>
}

export function defineTool({
  name,
  description,
  properties = {},
  required = [],
  execute,
  render,
  slow,
  summary,
  always,
  outputSchema,
}: DefineToolOptions): ToolDefinition {
  const parameters = {
    type: 'object' as const,
    properties,
    required,
    additionalProperties: false as const,
  }
  const prefixedName = withAuraToolPrefix(name)
  return {
    name: prefixedName,
    ...(summary ? { summary } : {}),
    ...(always ? { always: true } : {}),
    description,

    ...(slow ? { slow } : {}),
    parameters,
    output: {
      schema: outputSchema ?? toolResultSchema(),
      render:
        render ||
        ((_args, value) => {
          const v = (value ?? {}) as RenderedValue
          return [
            {
              type: 'text',
              text:
                v.ok === false
                  ? '✗ ' + (v.message || '没成功')
                  : v.message || fallbackResultText(value),
            },
          ]
        }),
    },
    async execute(args, exec) {
      try {
        const r = await execute(args || {}, exec)
        return JSON.parse(JSON.stringify(r ?? { ok: true })) as ToolResult
      } catch (error) {
        return { ok: false, message: String(error instanceof Error ? error.message : error) }
      }
    },
  }
}

export const str = (description: string): JsonSchemaProp => ({ type: 'string', description })
export const int = (description: string): JsonSchemaProp => ({ type: 'integer', description })
export const bool = (description: string): JsonSchemaProp => ({ type: 'boolean', description })
