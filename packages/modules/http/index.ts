import { apifoxFetch } from '../../../src/core/net/apifox.ts'
import { activeProfile } from '../../../src/core/service/profile-scope.ts'
import { createHttpClient } from '../../../src/core/module/context/http-client.ts'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { githubDownload, type DownloadTransport } from '../../../src/core/net/github-download.ts'
import { validGithubFile } from './github-file.ts'
import type { Dispatcher } from 'undici'
import { proxyDispatcher } from './proxy.ts'
import { discoverRule, effectiveRule, type ProxyRule } from './rules.ts'
import { Schema } from '../../../src/core/config/shape/schema.ts'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'

export const name = 'HTTP 请求'
export const usage =
  '需要代理时，为对应的 HTTP 服务实例配置 HTTP 或 SOCKS 代理。可在下方管理插件请求规则。'
export const description =
  '为插件发送 HTTP 请求。支持按实例配置 HTTP 或 SOCKS 代理，并为 GitHub 文件下载选择最快的有效线路。'
export const kind = 'service'
export const Config = Schema.object({
  githubProxy: Schema.boolean()
    .default(true)
    .title('是否在请求 GitHub 指令时使用代理')
    .description(
      '下载 GitHub 公开文件时，同时请求官方地址和全局设置中选中的镜像，采用最先通过校验的结果。',
    ),
  rules: Schema.array(
    Schema.object({
      plugin: Schema.string().required().description('插件或实例 ID'),
      proxy: Schema.string().default(''),
      enabled: Schema.boolean().default(true),
      moduleId: Schema.string(),
      name: Schema.string(),
      instanceOnly: Schema.boolean(),
      inherit: Schema.boolean(),
    }),
  )
    .default([])
    .hidden()
    .title('插件代理规则'),
})

export function apply(ctx: PluginContext) {
  const agents = new Map<string, Dispatcher>()
  const closeUnused = () => {
    const kept = new Set(
      (ctx.config.rules || []).filter((row) => row.enabled !== false).map((row) => row.proxy),
    )
    for (const row of ctx.root?.config?.runtimeProfiles || []) if (row.proxy) kept.add(row.proxy)
    for (const [url, agent] of agents)
      if (!kept.has(url)) {
        agents.delete(url)
        void agent.close()
      }
  }
  const provider = new AbortController()
  const prepareRequest = (
    caller: string,
    instance: string,
    displayName: string,
    init: RequestInit,
    signal: AbortSignal,
  ) => {
    const profile = activeProfile()
    if (profile?.proxy) {
      let dispatcher = agents.get(profile.proxy)
      if (!dispatcher) {
        dispatcher = proxyDispatcher(profile.proxy)
        agents.set(profile.proxy, dispatcher)
      }
      return { ...init, signal, dispatcher }
    }
    const rules: ProxyRule[] = ctx.config.rules || []
    const observed = discoverRule(rules, caller, instance, displayName)
    if (observed !== rules) ctx.updateConfig?.({ rules: observed })
    const rule = effectiveRule(observed, caller, instance)
    if (!rule || rule.enabled === false) return { ...init, signal }
    let dispatcher = agents.get(rule.proxy)
    if (!dispatcher) {
      dispatcher = proxyDispatcher(rule.proxy)
      agents.set(rule.proxy, dispatcher)
    }
    return { ...init, signal, dispatcher }
  }
  ctx.on('config', closeUnused)
  ctx.on('dispose', () => {
    provider.abort()
    for (const agent of agents.values()) void agent.destroy()
    agents.clear()
  })
  const service = {
    transport(caller: string, instance: string, displayName = caller): DownloadTransport {
      return {
        mirrors:
          ctx.config.githubProxy === false
            ? { proxyEnabled: false }
            : ctx.root?.config.github || {},
        fetcher(url, init) {
          return ctx.scope.run((signal) => {
            return fetch(url, prepareRequest(caller, instance, displayName, init, signal))
          }, init.signal ?? undefined)
        },
      }
    },
    fetch(
      caller: string,
      instance: string,
      url: string | URL,
      init: RequestInit = {},
      displayName = caller,
    ) {
      return githubDownload(
        service.transport(caller, instance, displayName),
        String(url),
        init,
        async (response, _mirrored, racing) =>
          racing ? validGithubFile(response, new URL(url)) : response,
      )
    },
    client(
      caller: string,
      instance: string,
      active,
      routeHelpers,
      displayName = caller,
      callerLifetime?: AbortSignal,
    ) {
      const request = (url: string | URL, init?: RequestInit) => {
        active?.()
        const signal =
          callerLifetime && init?.signal
            ? AbortSignal.any([callerLifetime, init.signal])
            : (callerLifetime ?? init?.signal)
        return service.fetch(caller, instance, url, { ...init, signal }, displayName)
      }

      return {
        ...routeHelpers,
        fetch: request,
        apifox: (input: string | URL | Request, init?: RequestInit) => apifoxFetch(request, input, init),
        request: createHttpClient({ fetch: request, providerSignal: provider.signal }),
        providerSignal: provider.signal,
        prepare(init: RequestInit) {
          const signals = [provider.signal, callerLifetime, init.signal].filter(
            (signal): signal is AbortSignal => !!signal,
          )
          return prepareRequest(caller, instance, displayName, init, AbortSignal.any(signals))
        },
        ...Object.fromEntries(
          ['get', 'post', 'put', 'patch', 'delete', 'head'].map((method) => [
            method,
            (url, init) => request(url, { ...init, method: method.toUpperCase() }),
          ]),
        ),
      }
    },
  }
  ctx.provide('http', service)
  return {
    async testService() {
      const server = createServer((_request, response) => response.end('aurabot-http'))
      try {
        const ready = once(server, 'listening')
        server.listen(0, '127.0.0.1')
        await ready
        const address = server.address() as AddressInfo
        const response = await ctx.http.fetch('http://127.0.0.1:' + address.port, {
          signal: AbortSignal.timeout(5000),
        })
        if (!response.ok || (await response.text()) !== 'aurabot-http')
          throw Error('HTTP 测试请求失败')
        return { ok: true, message: '本地 HTTP 请求成功' }
      } finally {
        server.close()
        server.closeAllConnections()
      }
    },
  }
}
