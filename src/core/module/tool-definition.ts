import { schemaToJSONSchema, validateSchema, type SchemaNode } from '../config/shape/schema.ts'
import { defineTool as buildTool } from '../../tools/index.ts'

export function defineTool<T>(spec: {
  summary?: string
  always?: boolean
  name: string
  description: string
  outputSchema?: Record<string, unknown>
  args: SchemaNode<T>
  run(args: T): unknown
}) {
  if (spec.args.type !== 'object') throw new TypeError('工具参数必须使用 Schema.object')
  const parameters = schemaToJSONSchema(spec.args)
  return buildTool({
    name: spec.name,
    always: spec.always,
    summary: spec.summary,
    outputSchema: spec.outputSchema,
    description: spec.description,
    properties: parameters.properties,
    required: parameters.required,
    async execute(input) {
      const result = validateSchema(spec.args, input)
      if (!result.ok) throw new TypeError(result.error)
      return spec.run(result.value as T)
    },
    render: (_args, value) => [
      { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) },
    ],
  })
}

export const toolService = {
  forPlugin(register: (tool: unknown, names: string[]) => () => void) {
    return { define: (tool: { name: string; execute: Function }) => register(tool, [tool.name]) }
  },
}
