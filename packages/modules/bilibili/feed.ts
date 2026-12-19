import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import type { BilibiliFeedUpdate } from '../../sdk/types/bilibili.js'

type Host = Pick<PluginContext, 'signal' | 'setTimeout' | 'parallel' | 'logger' | 'root' | 'profileId'>
type FeedRow = {
  id_str?: string
  type?: string
  modules?: {
    module_author?: { mid?: string | number; name?: string; pub_ts?: number }
    module_dynamic?: {
      desc?: { text?: string }
      major?: {
        opus?: { title?: string; summary?: { text?: string }; pics?: { url?: string }[] }
        draw?: { items?: { src?: string }[] }
        article?: { title?: string; desc?: string; covers?: string[] }
      }
    }
  }
}
type Page = { items: FeedRow[]; offset?: string; has_more?: boolean; update_baseline?: string }
type Read = (uid: string, baseline: string, offset: string) => Promise<Page>

function imageUrl(value: unknown) {
  if (typeof value !== 'string') return
  try {
    const url = new URL(value, 'https://i0.hdslb.com')
    if (
      !/^(https?:)?\/\//.test(value) ||
      !/^https?:$/.test(url.protocol) ||
      !url.hostname.endsWith('.hdslb.com') ||
      url.username ||
      url.password ||
      url.port
    )
      return
    url.protocol = 'https:'
    return url.href
  } catch {}
}

export function feedItem(accountUid: string, row: FeedRow): BilibiliFeedUpdate | undefined {
  const author = row?.modules?.module_author
  const content = row?.modules?.module_dynamic
  const authorUid = String(author?.mid ?? '')
  const dynamicId = String(row?.id_str ?? '')
  const publishedAt = Number(author?.pub_ts) * 1000
  if (
    !/^\d+$/.test(dynamicId) ||
    !/^\d+$/.test(authorUid) ||
    !Number.isFinite(publishedAt) ||
    publishedAt <= 0 ||
    !author ||
    !content ||
    !row.type
  )
    return
  const major = content.major
  const opus = major?.opus
  const pictures = opus?.pics ?? major?.draw?.items ?? major?.article?.covers ?? []
  const images = new Set<string>()
  for (const pic of Array.isArray(pictures) ? pictures : []) {
    const url = imageUrl(
      typeof pic === 'string'
        ? pic
        : pic && 'url' in pic
          ? pic.url
          : pic && 'src' in pic
            ? pic.src
            : undefined,
    )
    if (url) images.add(url)
  }
  const text = [
    ...new Set(
      [
        opus?.title || major?.article?.title,
        opus?.summary?.text || content.desc?.text || major?.article?.desc,
      ].filter((t) => typeof t === 'string' && t.trim()),
    ),
  ].join('\n')
  return {
    accountUid,
    dynamicId,
    authorUid,
    authorName: String(author.name || authorUid),
    publishedAt,
    type: String(row.type),
    text,
    images: [...images],
  }
}

function cursor() {
  return {
    ready: false,
    baseline: '',
    seen: new Set<string>(),
    since: Math.floor(Date.now() / 1000) * 1000,
  }
}

async function poll(
  uid: string,
  state: ReturnType<typeof cursor>,
  read: Read,
  emit: (item: BilibiliFeedUpdate) => Promise<void>,
) {
  const rows = new Map<string, BilibiliFeedUpdate>()
  let baseline = state.baseline
  let offset = ''
  for (let i = 0; i < 5; i++) {
    const page = await read(uid, state.baseline, offset)
    if (!Array.isArray(page?.items)) throw Error('关注动态响应无效')
    if (!offset && page.update_baseline) baseline = String(page.update_baseline)
    let overlap = false
    for (const raw of page.items) {
      const item = feedItem(uid, raw)
      if (!item) continue
      if (state.seen.has(item.dynamicId)) overlap = true
      rows.set(item.dynamicId, item)
    }
    if (
      !state.ready ||
      overlap ||
      !page.has_more ||
      !page.offset ||
      page.offset === offset ||
      !page.items.length
    )
      break
    offset = String(page.offset)
  }
  for (const item of [...rows.values()].sort((a, b) => a.publishedAt - b.publishedAt)) {
    if (state.seen.has(item.dynamicId)) continue
    if (state.ready && item.publishedAt >= state.since) await emit(item)
    state.seen.add(item.dynamicId)
  }
  state.ready = true
  state.baseline = baseline
  if (state.seen.size > 1000) state.seen = new Set([...state.seen].slice(-800))
}

export function createFeedMonitor(ctx: Host, read: Read) {
  const entries = new Map<
    string,
    { uid: string; count: number; state: ReturnType<typeof cursor>; cancel?: () => void; failures: number }
  >()
  function watch(uid: string) {
    if (!/^\d{1,32}$/.test(uid)) throw Error('无效的哔哩哔哩 UID')
    ctx.signal.throwIfAborted()
    const profile = ctx.profileId || ''
    const key = JSON.stringify([uid, profile])
    const entry = entries.get(key) ?? { uid, count: 0, state: cursor(), failures: 0, cancel: undefined }
    const live = () => !ctx.signal.aborted && entries.get(key) === entry
    async function tick() {
      if (!live()) return
      const state = entry.state
      let delay = 60000
      try {
        if (ctx.root.config.enabled && !ctx.root.config.debug) {
          await poll(
            uid,
            state,
            async (...args) => {
              if (!live() || entry.state !== state) throw Error('动态监听已停止')
              return read(...args)
            },
            async (item) => {
              if (
                live() &&
                state === entry.state &&
                ctx.root.config.enabled &&
                !ctx.root.config.debug
              )
                await ctx.parallel('bilibili/feed-update', profile ? { ...item, sourceProfile: profile } : item)
            },
          )
          entry.failures = 0
        } else entry.state = cursor()
      } catch (error) {
        if (!live()) return
        const retry = Number((error as { retryAfter?: number })?.retryAfter) || 0
        delay = Math.min(
          1800000,
          Math.max(retry * 1000, 60000 * 2 ** Math.min(4, ++entry.failures)),
        )
        if (entry.failures === 1 || entry.failures % 10 === 0)
          ctx.logger.warn(
            '关注动态读取失败，请检查哔哩哔哩账号 ' +
              uid +
              ' 的登录状态，' +
              delay / 1000 +
              ' 秒后重试',
          )
      }
      if (live()) entry.cancel = ctx.setTimeout(tick, delay)
    }
    if (!entry.count++) {
      entries.set(key, entry)
      void tick()
    }
    let closed = false
    return () => {
      if (closed) return
      closed = true
      if (--entry.count === 0) {
        entries.delete(key)
        entry.cancel?.()
      }
    }
  }
  return {
    watch,
    reset(uid: string) {
      for (const entry of entries.values()) if (entry.uid === uid) entry.state = cursor()
    },
  }
}
