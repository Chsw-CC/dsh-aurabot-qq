// 下载图片 / 语音：限大小、限协议、挡掉内网地址（防 SSRF）。也支持 base64:// 和本地文件。

import { readFileSync, statSync } from 'node:fs'
import { lookup } from 'node:dns/promises'
import { isIP, type LookupFunction } from 'node:net'
import { Agent } from 'undici'
import { isLanFile, lanFileType } from './lan-file.ts'
import { fileURLToPath } from 'node:url'

/** 下载 / 取图的可调项。 */
export interface FetchOptions {
  signal?: AbortSignal
  /** 最大字节数，默认 10MB。 */
  maxBytes?: number
  /** 单跳超时，默认 20 秒。 */
  timeoutMs?: number
  /** 允许读本地路径（QQ 网关和插件同机时给的可能是本地缓存），默认允许。 */
  allowLocal?: boolean
  /** 允许访问管理员配置的内网文件目录。 */
  allowLanFile?: boolean
  /** 注入 fetch（测试用 / 复用调用方的出口）。 */
  fetchImpl?: typeof fetch
}

/** fetchGuarded 额外允许注入 fetch（测试用）。 */
interface GuardedOptions extends FetchOptions { fetchImpl?: typeof fetch }

interface MediaElement { type?: string; attrs?: { url?: unknown; file?: unknown; path?: unknown } | null }

export interface MediaResolver {
  readAsset?(url: string, maxBytes: number): Promise<Buffer | undefined>
  supports?(capability: string): boolean
  internal?<T = any>(action: string, params?: Record<string, unknown>, options?: { timeoutMs?: number }): Promise<T>
}

/** IPv4 地址是不是内网 / 本机 / 保留地址。 */
function isPrivateIpv4 (ip: string): boolean {
  const o = String(ip || '').split('.').map(Number)
  if (o.length !== 4 || o.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return true
  const [a, b, c] = o
  return a === 0 || a === 10 || a === 127
    || (a === 100 && b >= 64 && b <= 127) // 100.64/10 运营商级 NAT
    || (a === 169 && b === 254) // 链路本地 / 云元数据
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0 && (c === 0 || c === 2)) // 192.0.0/24、192.0.2/24
    || (a === 192 && b === 88 && c === 99) // 6to4 中继
    // 198.18.0.0/15 是基准测试段，但 Clash/fake-ip 也用它；不能当内网拦，否则代理用户图片全挂
    || (a === 198 && b === 51 && c === 100) // 文档
    || (a === 203 && b === 0 && c === 113) // 文档
    || a >= 224 // 组播 / 保留
}

const v4FromGroups = (hi: number, lo: number): string => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`

/** 把 IPv6 文本拆成 8 个 16 位数字；不合法返回 null。 */
function v6Groups (ip: string): number[] | null {
  const s = String(ip || '').toLowerCase().split('%')[0]
  const parts = s.split('::')
  if (parts.length > 2) return null
  const head = parts[0] ? parts[0].split(':') : []
  const tail = parts.length === 2 ? (parts[1] ? parts[1].split(':') : []) : null
  if (tail === null) {
    if (head.length !== 8) return null
    return head.map(parseGroup)
  }
  const fill = 8 - head.length - tail.length
  if (fill < 0) return null
  return [...head, ...Array(fill).fill('0'), ...tail].map(parseGroup)
}

function parseGroup (x: string): number {
  if (!/^[0-9a-f]{1,4}$/.test(x)) return NaN
  return parseInt(x, 16)
}

/**
 * IPv6 里嵌的 IPv4（::ffff:a.b.c.d / ::ffff:xxxx:xxxx）已经在上层转成十六进制；
 * 这里统一按 16 位分组判断。IPv4-mapped、NAT64、6to4、Teredo 等能夹带内网 IPv4 的
 * 前缀在严格模式下整套拒绝，避免用一条公网 IPv6 骗过检查。
 */
function isPrivateIpv6 (g: number[] | null): boolean {
  if (!g || g.some((x) => !Number.isInteger(x) || x < 0 || x > 0xffff)) return true
  // :: 和 ::1
  if (g.every((x) => x === 0)) return true
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true
  // ::ffff:0:0/96（IPv4-mapped）：按最后 32 位当 IPv4 检查
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) {
    return isPrivateIpv4(v4FromGroups(g[6], g[7]))
  }
  // ::/96（IPv4-compatible，已废弃、不可全局路由）
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) return true
  // NAT64 64:ff9b::/96、64:ff9b:1::/48：可能映射到内网 IPv4，整段拒绝
  if (g[0] === 0x64 && g[1] === 0xff9b) return true
  // 6to4 2002::/16：内嵌任意 IPv4
  if (g[0] === 0x2002) return true
  // Teredo 2001:0000::/32
  if (g[0] === 0x2001 && g[1] === 0) return true
  // 文档 2001:db8::/32
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true
  // ULA fc00::/7
  if ((g[0] & 0xfe00) === 0xfc00) return true
  // 链路本地 fe80::/10
  if ((g[0] & 0xffc0) === 0xfe80) return true
  // 组播 ff00::/8
  if ((g[0] & 0xff00) === 0xff00) return true
  return false
}

export function isPrivateIp (ip: string | null | undefined): boolean {
  if (!ip) return true
  let s = String(ip).trim().toLowerCase().split('%')[0]
  if (!s) return true
  if (isIP(s) === 4) return isPrivateIpv4(s)
  // URL 解析器会把 [::ffff:192.168.1.1] 正规化成 [::ffff:c0a8:101]；
  // 这里再兼容 DNS 直接返回带点分 IPv4 的形态，先转成十六进制分组。
  if (s.includes('.')) {
    const m = s.match(/(\d{1,3}(?:\.\d{1,3}){3})$/)
    if (!m) return true
    const v4 = m[1].split('.').map(Number)
    if (v4.length !== 4 || v4.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return true
    s = s.slice(0, m.index) + (((v4[0] << 8) | v4[1]).toString(16)) + ':' + (((v4[2] << 8) | v4[3]).toString(16))
  }
  if (isIP(s) === 4) return isPrivateIpv4(s)
  return isPrivateIpv6(v6Groups(s))
}

// ---------- SSRF 防护强度 ----------
// 默认严格；setSsrpMode 保留给宿主/测试注入，未接面板时始终 strict。
let modeGetter: () => string = () => 'strict'
let fileDirectory = () => ''
export function setLanFileDirectory(read: () => string) { fileDirectory = read }
let downloadLimit = () => 50 * 1024 ** 2
export function setDownloadLimit(read: () => number) { downloadLimit = read }
export function setSsrpMode (fn: () => string): void { if (typeof fn === 'function') modeGetter = fn }
export const currentSsrpMode = (): 'strict' | 'loose' => (modeGetter() === 'loose' ? 'loose' : 'strict')

/** strict：只要有一个内网地址就拒绝；loose：全部都是内网才拒绝。 */
export function ssrfBlocked (ips: unknown, mode: 'strict' | 'loose' = currentSsrpMode()): boolean {
  const list = (Array.isArray(ips) ? ips : []).filter((x) => typeof x === 'string' && x)
  if (!list.length) return true
  return mode === 'loose' ? list.every(isPrivateIp) : list.some(isPrivateIp)
}

// Recheck DNS at socket creation and give the connector only public addresses.
function publicLookup(mode: 'strict' | 'loose'): LookupFunction {
  return (host, options, done) => {
    lookup(host, { all: true, verbatim: true }).then(rows => {
      if (ssrfBlocked(rows.map(row => row.address), mode)) throw Error('不允许访问内网地址')
      const usable = rows.filter(row => !isPrivateIp(row.address) && (!options.family || row.family === options.family))
      if (!usable.length) throw Error('没有可用的公网地址')
      if (options.all) done(null, usable)
      else done(null, usable[0].address, usable[0].family)
    }).catch(error => done(error, ''))
  }
}
const publicAgents = {
  strict: new Agent({ connect: { lookup: publicLookup('strict') } }),
  loose: new Agent({ connect: { lookup: publicLookup('loose') } }),
}
export async function assertPublicUrl (url: string): Promise<void> {
  const u = new URL(url)
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('只允许 http / https')
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase()
  if (!host || host === 'localhost' || host.endsWith('.localhost')) throw new Error('不允许访问本机地址')
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true, verbatim: true })).map((x) => x.address)
  if (ssrfBlocked(ips)) throw new Error('不允许访问内网地址')
}

/**
 * 手动跟重定向：每一跳都重新做 SSRF 检查，避免「公网地址 302 到你内网」。
 * 默认最多 5 跳；fetchImpl 只给测试注入。
 */
export async function fetchGuarded (url: string, o: GuardedOptions = {}): Promise<Response> {
  const fetchImpl = o.fetchImpl || fetch
  let current = String(url)
  for (let hop = 0; hop <= 5; hop++) {
    await assertPublicUrl(current)
    const timeout = AbortSignal.timeout(o.timeoutMs ?? 20000)
    const request = { signal: o.signal ? AbortSignal.any([o.signal, timeout]) : timeout, redirect: 'manual' as const, dispatcher: publicAgents[currentSsrpMode()] }
    const r = await fetchImpl(current, request)
    if ([301, 302, 303, 307, 308].includes(r.status)) {
      const loc = r.headers.get('location')
      if (loc) {
        await r.body?.cancel()
        current = new URL(loc, current).href
        continue
      }
    }
    return r
  }
  throw new Error('重定向次数太多')
}

export async function elementBytes (el: MediaElement | null | undefined, bot?: MediaResolver | null, o: FetchOptions = {}): Promise<Buffer> {
  const attrs = (el && el.attrs) || {}
  const tries = [attrs.url, attrs.file, attrs.path].filter((x): x is string => typeof x === 'string' && Boolean(x.trim()))
  let lastErr = null
  for (const src of tries) {
    try {
      if (bot?.readAsset && /^https?:\/\//i.test(src)) {
        const limit = Math.min(o.maxBytes ?? 10 * 1024 * 1024, downloadLimit())
        const asset = await bot.readAsset(src, limit)
        if (asset) {
          if (asset.length > limit) throw tooLarge(asset.length, limit)
          return asset
        }
      }
      return await fetchImage(src, o)
    } catch (error) {
      lastErr = error
    }
  }
  if (bot?.internal && typeof attrs.file === 'string' && attrs.file) {
    try {
      const info = await bot.internal<{ file?: string; url?: string }>('get_image', { file: attrs.file }, { timeoutMs: 15000 })
      for (const src of [info?.file, info?.url].filter(Boolean)) {
        try {
          return await fetchImage(src, o)
        } catch (error) {
          lastErr = error
        }
      }
    } catch (error) {
      lastErr = error
    }
  }
  throw lastErr || new Error('这个图片没有可用的地址')
}

/** 把字节数写成「10.3MB」这种人话。错误信息里带上实际大小和上限，模型才知道该怎么补救。 */
export function formatBytes (n: number | null | undefined): string {
  const v = Number(n) || 0
  if (v >= 1024 * 1024) return (v / 1024 / 1024).toFixed(1) + 'MB'
  if (v >= 1024) return Math.round(v / 1024) + 'KB'
  return v + 'B'
}

/**
 * 只丢一句「太大了」的话，模型只能猜是自己搞错了还是图真的太大，
 * 拿不到「多大 / 上限多少」就只能让主人换一张再试一次 —— 所以消息里两个数都要给。
 */
function tooLarge (actual: number, maxBytes: number): Error {
  return new Error(`文件太大：${formatBytes(actual)}，上限 ${formatBytes(maxBytes)}`)
}

/**
 * @param {string} src http(s) 地址 / base64://… / file:// / 本地绝对路径
 * @param {{maxBytes?:number, timeoutMs?:number, allowLocal?:boolean, fetchImpl?:Function}} [o]
 */
export async function fetchImage (src: unknown, o: FetchOptions = {}): Promise<Buffer> {
  const maxBytes = Math.min(o.maxBytes ?? 10 * 1024 * 1024, downloadLimit())
  const s = String(src || '').trim().replace(/^data:(?:image|audio)\/[\w.+-]+;base64,/i, 'base64://')
  if (!s) throw new Error('没有地址')
  if (s.startsWith('base64://')) {
    if (s.length - 9 > 4 * Math.ceil(maxBytes / 3)) throw tooLarge(Math.floor((s.length - 9) * 3 / 4), maxBytes)
    const buf = Buffer.from(s.slice(9), 'base64')
    if (buf.length > maxBytes) throw tooLarge(buf.length, maxBytes)
    return buf
  }
  if (/^https?:\/\//i.test(s)) {
    const lan = o.allowLanFile !== false && currentSsrpMode() === 'loose' && isLanFile(new URL(s), fileDirectory())
    const timeout = AbortSignal.timeout(o.timeoutMs ?? 20000)
    const r = lan ? await (o.fetchImpl || fetch)(s, {
      redirect: 'error', credentials: 'omit', signal: o.signal ? AbortSignal.any([o.signal, timeout]) : timeout,
    }) : await fetchGuarded(s, o)
    if (!r.ok) {
      await r.body?.cancel()
      throw new Error(`HTTP ${r.status}`)
    }
    const mime = r.headers.get('content-type')?.split(';')[0].trim().toLowerCase() || ''
    if (lan && !/^(image\/|audio\/|video\/|application\/(octet-stream|pdf|zip|ogg)$)/.test(mime)) {
      await r.body?.cancel()
      throw new Error('内网文件下载仅接受可识别的文件类型')
    }
    const len = Number(r.headers.get('content-length') || 0)
    if (len > maxBytes) {
      await r.body?.cancel().catch(() => {})
      throw tooLarge(len, maxBytes)
    }
    if (!r.body) throw new Error('响应没有内容')
    const reader = r.body.getReader()
    const chunks: Buffer[] = []
    let total = 0
    let checkedType = !lan
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value?.length ?? 0
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw tooLarge(total, maxBytes)
      }
      if (value) chunks.push(Buffer.from(value))
      if (!checkedType && total >= 12) {
        const types = lanFileType(Buffer.concat(chunks, 12))
        if (!types.length || (mime !== 'application/octet-stream' && !types.includes(mime))) {
          await reader.cancel()
          throw new Error('内网文件内容与文件类型不符')
        }
        checkedType = true
      }
    }
    if (!checkedType) throw new Error('内网文件缺少有效文件头')
    return Buffer.concat(chunks)
  }
  // 本地文件：只在调用方明确允许时读（QQ 网关在本机，给的可能是本地缓存路径）
  if (o.allowLocal !== false) {
    const p = s.startsWith('file://') ? fileURLToPath(s) : s
    if (/^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('/')) {
      if (statSync(p).size > maxBytes) throw tooLarge(statSync(p).size, maxBytes)
      return readFileSync(p)
    }
  }
  throw new Error('不认识的地址')
}
