import { browserStatus } from '../../../src/core/runtime/browser.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'

export const kind = 'service'
export const name = '浏览器'
export const description = '发现本机可用的浏览器并提供可执行文件路径。'

export function apply(ctx: PluginContext) {
  const service = { status: browserStatus }
  ctx.provide('browser', service)
  return {
    ...service,
    serviceReady: () => service.status().found,
    testService() {
      const status = browserStatus(true)
      if (!status.found) throw Error(status.message)
    },
  }
}
