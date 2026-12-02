import { sandboxAdapterId } from '../../../src/core/bot/sandbox.ts'

export function isLocalSandboxPage(page: { moduleId?: string; path: string }) {
  return page.moduleId === sandboxAdapterId && page.path === '/sandbox'
}

/** 通配监听地址由当前访问控制台的主机名补全，供 iframe 和新标签页共用。 */
export function pluginPageUrl(value: string) {
  const url = new URL(value, location.href)
  if (url.hostname === '0.0.0.0' || url.hostname === '[::]') url.hostname = location.hostname
  return url.href
}
