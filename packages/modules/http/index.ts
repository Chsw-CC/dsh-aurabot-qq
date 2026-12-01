import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { githubDownload, type DownloadTransport } from '../../../src/core/net/github-download.ts'
import { validGithubFile } from './github-file.ts'
import { ProxyAgent } from 'undici'
import { Schema } from '../../../src/core/config/shape/schema.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'

export const name = 'http'
export const description = '为插件发送 HTTP 请求。支持按插件配置 HTTP 代理，并为 GitHub 文件下载选择最快的有效线路。'
export const kind = 'service'
export const Config = Schema.object({
  githubProxy: Schema.boolean().default(true).title('是否在请求 GitHub 指令时使用代理')
    .description('下载 GitHub 公开文件时，同时请求官方地址和全局设置中选中的镜像，采用最先通过校验的结果。'),
  rules: Schema.array(Schema.object({
    plugin: Schema.string().required().description('插件或实例 ID'),
    proxy: Schema.string().default('http://127.0.0.1:7890').required().description('HTTP 代理地址'),
  })).role('table').default([]).title('插件代理规则').description('未添加或未匹配规则的插件默认直连。'),
})

export function apply(ctx: PluginContext) {
  const agents = new Map<string, ProxyAgent>()
  const lifetime = new AbortController()
  const closeUnused = () => {
    const kept = new Set((ctx.config.rules || []).map(row => row.proxy))
    for (const [url, agent] of agents) if (!kept.has(url)) {
      agents.delete(url)
      void agent.close()
    }
  }
  ctx.on('config', closeUnused)
  ctx.effect(() => {
    lifetime.abort()
    for (const agent of agents.values()) void agent.destroy()
    agents.clear()
  })
  const service = {
    transport(caller: string, instance: string): DownloadTransport {
      const rules = ctx.config.rules || []
      const rule = rules.find(row => row.plugin === instance) || rules.find(row => row.plugin === caller)
      return {
        mirrors: ctx.config.githubProxy === false ? { proxyEnabled: false } : ctx.root?.config.github || {},
        fetcher(url, init) {
          const signal = init.signal ? AbortSignal.any([lifetime.signal, init.signal]) : lifetime.signal
          if (!rule) return fetch(url, { ...init, signal })
          let dispatcher = agents.get(rule.proxy)
          if (!dispatcher) {
            dispatcher = new ProxyAgent(rule.proxy)
            agents.set(rule.proxy, dispatcher)
          }
          return fetch(url, { ...init, dispatcher, signal } as RequestInit)
        },
      }
    },
    fetch(caller: string, instance: string, url: string | URL, init: RequestInit = {}) {
      return githubDownload(service.transport(caller, instance), String(url), init,
        async (response, _mirrored, racing) => racing ? validGithubFile(response, new URL(url)) : response)
    },
    client(caller: string, instance: string, active, routeHelpers) {
      const request = (url: string | URL, init?: RequestInit) => {
        active?.()
        return service.fetch(caller, instance, url, init)
      }
      // 旧版插件使用 http.body 等读取面板请求。
      return { ...routeHelpers, fetch: request,
        ...Object.fromEntries(['get', 'post', 'put', 'patch', 'delete', 'head'].map(method =>
          [method, (url, init) => request(url, { ...init, method: method.toUpperCase() })])) }
    },
  }
  ctx.provide('http', service)
  return { async testService() {
    const server = createServer((_request, response) => response.end('aurabot-http'))
    try {
      const ready = once(server, 'listening')
      server.listen(0, '127.0.0.1')
      await ready
      const address = server.address() as AddressInfo
      const response = await ctx.http.get('http://127.0.0.1:' + address.port, { signal: AbortSignal.timeout(5000) })
      if (!response.ok || await response.text() !== 'aurabot-http') throw Error('HTTP 测试请求失败')
      return { ok: true, message: '本地 HTTP 请求成功' }
    } finally {
      server.close()
      server.closeAllConnections()
    }
  } }

}
