// 面板/模块接口的 HTTP 底座：响应编码、请求体读取、访问闸（本机 / Host / CSRF）与路由登记。

import { encodeResponse } from '../../src/core/net/http-compress.ts'
import { redact } from '../../src/core/support/log/redact.ts'

export interface HttpOptions {
  ctx: any
  getConfig: () => any
  log: any
  prefix: string
  getMods: () => { routeAccess: (path: string, method?: string) => string | null; handle: (path: string, req: any, res: any) => unknown } | null
}

export type RouteOptions = Partial<Record<"skipHostCheck", any>>

export function createHttp ({ ctx, getConfig, log, prefix, getMods } : HttpOptions) {

  // ---------- 面板接口的小工具 ----------
  const send = (res, code, body, type = 'application/json; charset=utf-8', req = null) => {
    try {
      const { payload, encoding } = encodeResponse(body, type, req?.headers?.['accept-encoding'] || '')
      res.statusCode = code
      res.setHeader?.('content-type', type)
      res.setHeader?.('cache-control', 'no-store')
      if (encoding) {
        res.setHeader?.('content-encoding', encoding)
        res.setHeader?.('vary', 'accept-encoding')
      }
      res.end?.(payload)
    } catch (error) {}
  }
  const readBody = async (req): Promise<Record<string, any>> => {
    let s = ''
    try { for await (const c of req) s += c } catch (error) {}
    try { return JSON.parse(s || '{}') } catch (error) { return {} }
  }
  /** 原样读请求体（上传大文件用），超过 max 字节就报错。 */
  const readRaw = async (req, max) => {
    const parts = []
    let n = 0
    for await (const c of req) {
      const b = Buffer.isBuffer(c) ? c : Buffer.from(c)
      n += b.length
      if (n > max) throw new Error(`文件太大了（最多 ${Math.round(max / 1024 / 1024)}MB）`)
      parts.push(b)
    }
    return Buffer.concat(parts)
  }
  const query = (req) => {
    try { return Object.fromEntries(new URL(req.url, 'http://x').searchParams) } catch (error) { return {} }
  }
  // 核心自己的接口登记成精确路径；模块的接口都走一个前缀路由，请求进来再查表
  // （模块随时开关、重新加载；关着的模块的接口回「模块没开」，面板不会白屏）
  const answer = async (req, res, fn) => {
    try {
      const r = await fn()
      if (r !== undefined) send(res, res.statusCode || 200, r, 'application/json; charset=utf-8', req)
    } catch (error) {
      send(res, 200, { ok: false, message: redact(String(error && error.message ? error.message : error)) }, 'application/json; charset=utf-8', req)
    }
  }
  // 管理面只允许本机：socket 是回环才算本机，转发头一律不信；/ext、/asset、/open 有各自的令牌鉴权。
  const isLoopbackAddr = (ip) => {
    const s = String(ip || '')
    return s === '::1' || s === '127.0.0.1' || s === '::ffff:127.0.0.1' || /^127\./.test(s) || s.startsWith('::ffff:127.')
  }
  const normAddr = (ip) => String(ip || '').trim().replace(/^::ffff:/i, '').replace(/^\[|\]$/g, '')
  const requestIsLocal = (req) => {
    const sock = normAddr(req?.socket?.remoteAddress || req?.connection?.remoteAddress || '')
    return !sock || isLoopbackAddr(sock)
  }
  // DSH validates the host-bound login cookie and the browser's Origin.
  const lanOwner = req => {
    const address = getConfig()?.consoleNetwork?.host
    if (!address || isLoopbackAddr(address) || address !== normAddr(req?.socket?.localAddress)) return false
    if (stripHostPort(req.headers?.host) !== address) return false
    return ctx.get?.('connection')?.admit(req)?.peer?.principal?.kind === 'owner'
  }
  const ADMIN_EXEMPT_PREFIXES = [prefix + '/ext/', prefix + '/asset/', prefix + '/open/']
  const panelBlocked = (req, res, force = false) => {
    let path = ''
    try { path = new URL(req.url, 'http://x').pathname } catch { return false }
    if (!path.startsWith(prefix + '/') && path !== prefix) return false
    if (!force && ADMIN_EXEMPT_PREFIXES.some((p) => path.startsWith(p))) return false
    if (requestIsLocal(req) || lanOwner(req)) return false
    log.warn(`管理接口拒绝远端访问：${path}`)
    send(res, 403, { ok: false, message: isLoopbackAddr(getConfig()?.consoleNetwork?.host || '127.0.0.1') ? '管理接口只允许本机访问' : '内网管理需要使用已登录的 DSH 控制台' })
    return true
  }
  const normalizeHost = (raw) => String(raw || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  const stripHostPort = (raw) => String(raw || '').replace(/:\d+$/, '')
  const localHost = (raw) => {
    const h = normalizeHost(raw)
    return Boolean(h) && (h === 'localhost' || h.endsWith('.localhost') || isLoopbackAddr(h))
  }
  const originAllowed = (hostname) => localHost(hostname)
  /** Host 必须是回环或 localhost，挡 DNS rebinding。 */
  const hostAllowedForAdmin = (hostRaw) => localHost(stripHostPort(hostRaw))
  /** Host 校验 + 失败响应。只用于管理面（模块路由的 Host 另有 Host 闸策略）。 */
  const adminHostBlocked = (req, res) => {
    const hostHeader = String(req.headers?.host || '')
    if (hostAllowedForAdmin(hostHeader) || lanOwner(req)) return false
    log.warn(`管理接口拒绝异常 Host：${hostHeader}`)
    send(res, 403, { ok: false, message: '管理接口只接受本机回环或 localhost' })
    return true
  }
  /** CSRF 闸：所有改状态的方法都要过同源校验。
   *  背景：恶意网页可以从攻击者页面 `fetch('http://127.0.0.1:<port>/save', {method:'POST'})`——
   *  请求 socket 是本机回环（面板闸放行）、方法 POST、跨站。没有 CSRF 校验的话
   *  `/save`、`/panel/pet/public-base`、rotate、client-package 全都能被恶意页面打穿，无需暴露端口。
   *  口径：
   *    ① 只管写方法（GET/HEAD/OPTIONS 不管——它们不该有副作用）；
   *    ② 浏览器一定带 `Sec-Fetch-Site`：值不在 {same-origin, same-site, none} → 跨站，拒；
   *    ③ 浏览器跨站 fetch 也一定带 `Origin`：主机名不在同源白名单 → 拒；
   *    ④ 两者都没有 = 非浏览器客户端（curl / 脚本）——不是 CSRF 载体，放行，
   *       它们的防线是各自的鉴权（管理面 = 本机闸，/open/* = Bearer 密钥）。 */
  const csrfBlocked = (req, res) => {
    const method = String(req.method || 'GET').toUpperCase()
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false
    const site = String(req.headers?.['sec-fetch-site'] || '').trim().toLowerCase()
    if (site && !['same-origin', 'same-site', 'none'].includes(site)) {
      log.warn(`CSRF 拒绝（Sec-Fetch-Site=${site}）：${req.method} ${req.url}`)
      send(res, 403, { ok: false, message: '跨站请求被拒绝（Sec-Fetch-Site 不符）' })
      return true
    }
    const origin = String(req.headers?.origin || '').trim()
    if (origin) {
      let host = ''
      try { host = new URL(origin).hostname } catch {}
      if (!originAllowed(host) && !lanOwner(req)) {
        log.warn(`CSRF 拒绝（Origin=${origin}）：${req.method} ${req.url}`)
        send(res, 403, { ok: false, message: '跨站请求被拒绝（Origin 不在同源白名单）' })
        return true
      }
    }
    return false
  }
  /** 面板闸：面板写/读接口统一过它（见上方 panelBlocked 说明）。
   *  opts.skipHostCheck：给 /open/* 这类「非浏览器、自带密钥鉴权」的接口用——
   *  它们没有浏览器同源概念，跨机调用是正常用法，Host 允许名单不该拦。 */
  const route = (path, handler, opts : RouteOptions = {}) => ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: prefix + path,
    handler: (req, res) => answer(req, res, () => {
      if (panelBlocked(req, res)) return undefined
      if (!opts.skipHostCheck && adminHostBlocked(req, res)) return undefined // DNS rebinding 防护（含 GET）
      if (csrfBlocked(req, res)) return undefined
      return handler(req, res)
    }),
  }), `aurabot: 路由 ${path}`)
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: prefix, // DSH 按「路径 = 前缀 或 以 前缀/ 开头」匹配，前缀本身不带结尾的 /
    handler: (req, res) => answer(req, res, () => {
      let path = ''
      try { path = new URL(req.url, 'http://x').pathname } catch (error) {}
      // 模块 prefix 路由也过 CSRF：实测本机 socket + 恶意 Origin 能跨站打
      // POST /aurabot/api/heybox/run、/ext/phone/run 等无 token 的模块路由（真实触发逛/ADB）。
      // 模块路由有自己的 Host 闸与鉴权，但同样缺跨站防护；桌宠 native 客户端不带 Origin，
      // 不受影响；桌面面板的 fetch 是同源，也不受影响。
      if (csrfBlocked(req, res)) return undefined
      const admin = getMods().routeAccess(path, req.method) === 'panel'
      if (panelBlocked(req, res, admin) || (admin && adminHostBlocked(req, res))) return undefined
      return getMods().handle(path, req, res)
    }),
  }), 'aurabot: 模块接口')

  return { send, readBody, readRaw, query, answer, route, panelBlocked, adminHostBlocked, csrfBlocked, isLoopbackAddr }
}
