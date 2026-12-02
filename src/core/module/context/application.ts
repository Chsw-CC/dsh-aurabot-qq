import { dependencyEntries, type Dependencies } from '../dependency-declaration.ts'
import { Context } from './runtime.ts'
import { createHttpClient } from './http-client.ts'
import { normalize } from '../../message/element/element.ts'
import type { Element } from '../../../types/core/element.ts'
import type { PluginContextExtras } from '../../../types/plugin/ctx.ts'

type Services = NonNullable<PluginContextExtras['services']>
export const availability = (name: string) => 'aurabot:service:' + name

/** Cordis owns dependency activation. Actual service access still uses the plugin's host facade. */
export function linkServices(root: Context, services: Services) {
  const active = new Map<string, () => void>()
  const update = (name: string, present: boolean) => {
    if (present && !active.has(name)) active.set(name, root.set(availability(name), { read: () => services.get(name) }))
    if (!present) { active.get(name)?.(); active.delete(name) }
  }
  for (const name of services.names()) update(name, true)
  const off = services.onChange?.(update)
  return () => { off?.(); for (const dispose of active.values()) dispose(); active.clear() }
}

export function serviceKey(native: Context, name: string) {
  return native.get(availability(name)) != null || native.get(name) == null ? availability(name) : name
}

export function dependencyKeys(native: Context, deps: Dependencies) {
  return Object.fromEntries(dependencyEntries(deps).map(([name, meta]) => [serviceKey(native, name), meta]))
}

export function applicationServices(root: Context) {
  const has = (name: string) => root.get(availability(name)) != null || root.get(name) != null
  return {
    has,
    onChange(listener: (name: string, present: boolean) => void) {
      return root.on('internal/service', key => {
        const name = key.startsWith('aurabot:service:') ? key.slice('aurabot:service:'.length) : key
        listener(name, has(name))
      })
    },
  }
}

export function childLifetime(parent: AbortSignal, native: Context) {
  const controller = new AbortController()
  const signal = AbortSignal.any([parent, controller.signal])
  const track = <T extends () => unknown>(cleanup: T) => {
    if (!signal.aborted) return native.collect('aurabot', cleanup)
    cleanup()
    return () => {}
  }
  native.on('dispose', () => controller.abort())
  return { signal, track }
}

const applications = new WeakMap<object, Context>()

export function bindApplication(pipeline: object, app: Context) {
  applications.set(pipeline, app)
  return () => { if (applications.get(pipeline) === app) applications.delete(pipeline) }
}

export function sessionText(pipeline: object | undefined, path: string, params: object = {}, locales: string[] = []) {
  return applications.get(pipeline)?.i18n.text(locales, [path], params) ?? path
}

export async function renderComponents(pipeline: object, elements: Element[], session: any) {
  const app = applications.get(pipeline)
  if (!app) return elements
  async function transform(nodes: Element[], depth: number): Promise<Element[]> {
    if (depth > 64) throw Error('消息组件递归超过 64 层')
    const result: Element[] = []
    for (const node of nodes) {
      const render = app.get('component:' + node.type)
      if (render) {
        const current = Object.create(session ?? null)
        current.transform = source => transform(normalize(source), depth + 1)
        result.push(...await transform(normalize(await render(node.attrs, node.children || [], current)), depth + 1))
      } else if (node.children?.length) result.push({ ...node, children: await transform(node.children, depth + 1) })
      else result.push(node)
    }
    return result
  }
  const has = (nodes: Element[]) => nodes.some(n => app.get('component:' + n.type) || (n.children?.length && has(n.children)))
  return has(elements) ? transform(elements, 0) : elements
}

export function matchResponse(app: Context, session: any, matcher: any) {
  if (!app.filter(session) || (matcher.appel && !session.isDirect && !session.addressed)) return
  const text = session.stripped?.content ?? session.content ?? ''
  const pattern = matcher.pattern
  const captures = pattern instanceof RegExp ? new RegExp(pattern.source, pattern.flags).exec(text) :
    (matcher.fuzzy ? text.startsWith(pattern) : text === pattern) ? [pattern] : null
  if (!captures) return
  return async () => normalize(typeof matcher.response === 'function' ? await matcher.response(session, captures) : matcher.response)
}

export function createScopedHttpClient(raw, ctx: Context) {
  return createHttpClient(raw, (ctx[Context.intercept] as Record<string, any>).http || {}, (event, ...args) => ctx.emit(event, ...args))
}
