import { isSchema, Schema, schemaToField } from '../../config/shape/schema.ts'
import type { DynamicSchemaProvider as Provider, RuntimeServices } from '../../../types/plugin/runtime-api.ts'

export class DynamicSchemas {
  private entries = new Map<string, { owner: object; provider: Provider }>()

  forPlugin(
    owner: object,
    onDispose: (cleanup: () => void) => void,
  ): RuntimeServices['schema'] {
    const wrapper = Object.assign(
      function schemaFacade(...args: unknown[]) {
        return (Schema as unknown as (...input: unknown[]) => unknown)(...args)
      },
      Schema,
      {
        set: (name: string, provider: Provider) => {
          const previous = this.entries.get(name)
          if (previous && previous.owner !== owner) throw Error('动态配置名称已被占用：' + name)
          if (previous) {
            previous.provider = provider
            return
          }
          const entry = { owner, provider }
          this.entries.set(name, entry)
          onDispose(() => {
            if (this.entries.get(name) === entry) this.entries.delete(name)
          })
        },
      },
    )
    return wrapper as unknown as RuntimeServices['schema']
  }

  async options(name: string, draft: Record<string, unknown>) {
    const entry = this.entries.get(name)
    if (!entry) throw Error('候选项来源未启用：' + name)
    const provider = entry.provider
    const schema = isSchema(provider) ? provider : await provider(draft)
    const field = schemaToField(schema, '')
    if (field.type !== 'select' || !field.options)
      throw Error('候选项来源需要返回单选 Schema.union')
    return field.options
  }
}
