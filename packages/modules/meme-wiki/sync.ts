/**
 * 云端同步（cnmeme.wiki）与萌娘百科（zh.moegirl.org.cn）在线补全。
 */
import type { Browser } from 'puppeteer-core'
import type { MemeEntry } from './store.ts'

const CNMEME_PUBLIC_API = 'https://cnmeme.wiki/api/v1/public/memes'
const CNMEME_SEARCH_API = 'https://cnmeme.wiki/api/v1/wiki/entries'
const MOEGIRL_OPENSEARCH = 'https://zh.moegirl.org.cn/api.php'
const MOEGIRL_SEARCH_URL = 'https://zh.moegirl.org.cn/index.php?search='
const USER_AGENT = 'AuraBot/2.0 (MemeWiki)'
export const CNMEME_MAX_PAGE_SIZE = 30

export interface SyncProgress {
  running: boolean
  mode?: 'manual' | 'init' | 'incremental' | ''
  fetchedPages: number
  fetchedItems: number
  totalPages: number
  lastError: string
  lastSyncedAt: string
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(!signal?.aborted)
  if (signal?.aborted) return Promise.resolve(false)
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve(true)
    }, ms)
    timer.unref?.()
    const onAbort = () => {
      clearTimeout(timer)
      resolve(false)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function cleanText(text: unknown, max = 900): string {
  return String(text || '')
    .replace(/^#+\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

function mapCnMemeItem(raw: Record<string, unknown>): MemeEntry | null {
  const title = cleanText(raw.title, 96)
  const summary = cleanText(raw.summary || raw.content_preview, 1000)
  if (!title || !summary) return null
  return {
    title,
    summary,
    aliases: Array.isArray(raw.aliases) ? raw.aliases.map(v => cleanText(v, 64)).filter(Boolean) : [],
    keywords: Array.isArray(raw.keywords) ? raw.keywords.map(v => cleanText(v, 64)).filter(Boolean) : [],
    tags: Array.isArray(raw.tags) ? raw.tags.map(v => cleanText(v, 32)).filter(Boolean) : [],
    slug: cleanText(raw.slug, 128) || undefined,
    updatedAt: cleanText(raw.updated_at, 64) || undefined,
    source: 'cloud',
  }
}

/** 从 cnmeme.wiki 分页拉取云端词库。 */
export async function fetchCnMemePages(options: {
  maxPages?: number
  pageSize?: number
  signal?: AbortSignal
  delayBetweenPagesMs?: number
  onPage?: (info: { page: number; fetchedItems: number }) => void
  onPageItems?: (items: MemeEntry[], info: { page: number; fetchedItems: number }) => boolean | void
} = {}): Promise<MemeEntry[]> {
  const pageSize = Math.max(1, Math.min(CNMEME_MAX_PAGE_SIZE, options.pageSize ?? CNMEME_MAX_PAGE_SIZE))
  const maxPages = Math.max(1, Math.min(200, options.maxPages ?? 30))
  const delayMs = Math.max(0, Number(options.delayBetweenPagesMs) || 0)
  const collected: MemeEntry[] = []
  for (let page = 0; page < maxPages; page++) {
    if (options.signal?.aborted) break
    if (page > 0 && delayMs > 0) {
      const ok = await sleepAbortable(delayMs, options.signal)
      if (!ok) break
    }
    const offset = page * pageSize
    const url = `${CNMEME_PUBLIC_API}?limit=${pageSize}&offset=${offset}`
    const requestSignal = options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(15_000)])
      : AbortSignal.timeout(15_000)
    const resp = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: requestSignal,
    })
    if (!resp.ok) {
      let detail = ''
      try {
        const body = (await resp.json()) as { detail?: unknown; message?: unknown }
        if (typeof body?.detail === 'string') detail = body.detail
        else if (Array.isArray(body?.detail) && body.detail[0]?.msg) detail = String(body.detail[0].msg)
        else if (typeof body?.message === 'string') detail = body.message
      } catch {}
      throw Error(`cnmeme.wiki 同步失败（HTTP ${resp.status}${detail ? '：' + detail : ''}）`)
    }
    const payload = (await resp.json()) as { items?: Record<string, unknown>[]; has_more?: boolean }
    const items = Array.isArray(payload.items) ? payload.items : []
    const pageEntries: MemeEntry[] = []
    for (const raw of items) {
      const mapped = mapCnMemeItem(raw)
      if (mapped) {
        pageEntries.push(mapped)
        collected.push(mapped)
      }
    }
    const info = { page: page + 1, fetchedItems: collected.length }
    options.onPage?.(info)
    const keepGoing = options.onPageItems?.(pageEntries, info)
    if (keepGoing === false) break
    if (!payload.has_more || items.length < pageSize) break
  }
  return collected
}

/** 在线查询 cnmeme.wiki（使用经过验证的 q 参数，而非未过滤的 keyword）。 */
export async function searchCnMemeOnline(query: string, limit = 3): Promise<MemeEntry[]> {
  const q = cleanText(query, 120)
  if (!q) return []
  try {
    const url = `${CNMEME_SEARCH_API}?q=${encodeURIComponent(q)}&limit=${Math.max(1, Math.min(10, limit))}`
    const resp = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(8_000),
    })
    if (!resp.ok) return []
    const data = (await resp.json()) as { items?: Record<string, unknown>[] }
    return (Array.isArray(data.items) ? data.items : [])
      .map(mapCnMemeItem)
      .filter((item): item is MemeEntry => Boolean(item))
  } catch {
    return []
  }
}

export interface MoegirlHit {
  title: string
  summary: string
  url: string
  source: 'moegirl'
}

interface PuppeteerLike {
  launch(options?: Record<string, unknown>): Promise<Browser>
}

/**
 * 萌娘百科（zh.moegirl.org.cn）在线补全：
 * 1. 先查 opensearch 轻量接口（毫秒级、无 Cloudflare 拦截）；
 * 2. 若未命中且启用了内置浏览器服务，则通过真实浏览器访问 zh.moegirl.org.cn 全文搜索，
 *    可覆盖社区词库尚未收录的二次元/时事热梗（例如「鱼灾」→「DeepSeek娘」）。
 */
export async function searchMoegirlOnline(
  query: string,
  puppeteer?: PuppeteerLike | null,
  limit = 3,
): Promise<MoegirlHit[]> {
  const q = cleanText(query, 120)
  if (!q) return []
  const hits: MoegirlHit[] = []
  try {
    const url = `${MOEGIRL_OPENSEARCH}?action=opensearch&search=${encodeURIComponent(q)}&limit=${limit}&format=json`
    const resp = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(6_000),
    })
    if (resp.ok) {
      const payload = (await resp.json()) as [string, string[], string[], string[]]
      const titles = Array.isArray(payload?.[1]) ? payload[1] : []
      const descs = Array.isArray(payload?.[2]) ? payload[2] : []
      const urls = Array.isArray(payload?.[3]) ? payload[3] : []
      for (let i = 0; i < titles.length && hits.length < limit; i++) {
        const title = cleanText(titles[i], 96)
        if (!title) continue
        hits.push({
          title,
          summary: cleanText(descs[i], 500) || `萌娘百科词条「${title}」`,
          url: urls[i] || `https://zh.moegirl.org.cn/${encodeURIComponent(title)}`,
          source: 'moegirl',
        })
      }
    }
  } catch {}

  if (hits.length > 0 && hits.some(item => item.summary && !item.summary.startsWith('萌娘百科词条'))) {
    return hits
  }

  if (!puppeteer || typeof puppeteer.launch !== 'function') return hits
  let browser: Browser | null = null
  try {
    browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] })
    const page = await browser.newPage()
    await page.setUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    )
    const targetUrl = hits[0]?.url || `${MOEGIRL_SEARCH_URL}${encodeURIComponent(q)}`
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 15_000 })
    await page.waitForSelector('.mw-search-results, #mw-content-text p', { timeout: 6_000 }).catch(() => {})
    const extracted = await page.evaluate((maxItems: number) => {
      const doc = (globalThis as any).document
      const loc = (globalThis as any).location
      const results: Array<{ title: string; summary: string; url: string }> = []
      const items = doc.querySelectorAll('.mw-search-result')
      if (items.length > 0) {
        for (const el of Array.from(items as any[]).slice(0, maxItems)) {
          const link = el.querySelector('.mw-search-result-heading a')
          const snippet = el.querySelector('.searchresult')?.textContent || ''
          if (link?.textContent) {
            results.push({
              title: link.textContent.trim(),
              summary: snippet.replace(/\s+/g, ' ').trim(),
              url: link.href,
            })
          }
        }
        return results
      }
      const heading = doc.querySelector('#firstHeading')?.textContent?.trim() || doc.title
      const paras = Array.from(doc.querySelectorAll('#mw-content-text .mw-parser-output > p') as any[])
        .map((p: any) => (p.textContent || '').replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim())
        .filter(text => text.length > 12)
      if (heading && paras.length) {
        results.push({
          title: heading,
          summary: paras.slice(0, 2).join(' ').slice(0, 420),
          url: loc.href,
        })
      }
      return results
    }, limit)
    if (extracted.length) {
      return extracted.map(item => ({ ...item, source: 'moegirl' as const }))
    }
  } catch {
    // 浏览器不可用或被质询时优雅降级返回 opensearch 结果
  } finally {
    if (browser) await browser.close().catch(() => {})
  }
  return hits
}
