import { readSticker, type StickerSource } from '../../../src/core/message/media/sticker.ts'
import { h, type Element } from '../../../src/core/message/element/element.ts'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync } from 'node:fs'
import { basename, join } from 'node:path'
import { dataDir, readJson, writeJson } from '../../../src/core/store/index.ts'
import { fileLimitBytes } from '../../../src/core/message/media/limits.ts'
import { imageSize, mimeOf, stickerSizeOk } from '../../../src/core/message/media/inspect.ts'
import { askModel, canSeeImages } from '../../../src/core/llm/index.ts'

interface AddOptions {
  name?: string
  tags?: string[]
  from?: string
  upload?: boolean
  element?: Element
}
const metadataOf = (element?: Element) =>
  Object.fromEntries(Object.entries(element?.attrs ?? {}).filter(([key]) => key.includes(':')))
interface CaptionOptions {
  all?: boolean
  limit?: number
}
type RemoveOptions = { remote?: boolean }
type ImportOptions = { limit?: number }
interface StoreOptions {
  dsh: Parameters<typeof canSeeImages>[0]
  generate?: (options: any) => Promise<string>
  getConfig: () => any
  source?: () => StickerSource | undefined
  log: { info: Function; warn: Function; debug: Function }
  directory?: string
}

export const PANEL_UPLOAD_MAX_BYTES = 20 * 1024 * 1024

const ext = (mime) =>
  ({ 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' })[mime] || 'jpg'

export const DEFAULT_TAGS = ['开心', '卖萌', '生气', '委屈', '无语', '嘲讽', '疑惑', '早晚安']

export function matchSticker(items, query) {
  const q = String(query || '').trim()
  if (!q || !items.length) return null
  let best = null
  let bestScore = 0
  for (const it of items) {
    const hay = [it.name || '', ...(it.tags || [])]
    let s = 0
    for (const h of hay) {
      if (!h) continue
      if (h === q) s = Math.max(s, 10)
      else if (h.includes(q) || q.includes(h)) s = Math.max(s, 6)
      else {
        const common = [...q].filter((c) => h.includes(c)).length
        if (common >= 2) s = Math.max(s, (common / Math.max(q.length, 1)) * 4)
      }
    }
    if (s > bestScore || (s === bestScore && s > 0 && Math.random() < 0.5)) {
      best = it
      bestScore = s
    }
  }
  return bestScore >= 1.5 ? best : null
}

export const NEVER_RANDOM = '不随机'

export function pickForReply(items, replyText) {
  if (!items.length) return null
  const pool = items.filter((i) => !(i.tags || []).includes(NEVER_RANDOM))
  if (!pool.length) return null
  const words = DEFAULT_TAGS.concat(pool.flatMap((i) => i.tags || []))
  for (const w of words) {
    if (w && String(replyText).includes(w)) {
      const m = matchSticker(pool, w)
      if (m) return m
    }
  }
  return pool[Math.floor(Math.random() * pool.length)]
}

export function pickEvict(items) {
  const pool = items.filter((i) => !['manual', 'panel', 'chat', 'tool'].includes(i.from))
  if (!pool.length) return null
  return pool
    .slice()
    .sort(
      (a, b) =>
        (a.uses || 0) - (b.uses || 0) || (a.lastUsed || a.at || 0) - (b.lastUsed || b.at || 0),
    )[0]
}

export function createStickerStore({
  dsh,
  generate = (options) => askModel(dsh, options),
  getConfig,
  source = () => undefined,
  log,
  directory = dataDir('stickers'),
}: StoreOptions) {
  const recent: number[] = []
  const indexFile = join(directory, 'index.json')
  const loadLibrary = () => {
    const data = readJson(indexFile, () => ({ items: [] }))
    return Array.isArray(data?.items) ? data : { items: [] }
  }
  const saveLibrary = (lib) => writeJson(indexFile, lib)
  const stickerPath = (item) => join(directory, basename(String(item.file)))
  const accountFor = (item) => {
    const account = source()
    return account && account.selfId === item.accountId ? account : undefined
  }
  async function syncFavorite(item, account: StickerSource | undefined) {
    if (!account?.add || !account.active() || disposed) return
    try {
      const id = await account.add(stickerPath(item))
      if (!id || !account.active() || disposed) return
      const latest = loadLibrary()
      const saved = latest.items.find(
        (row) => row.md5 === item.md5 && row.revision === item.revision,
      )
      if (!saved) return
      saved.emojiId = item.emojiId = id
      saved.accountId = item.accountId = account.selfId
      saveLibrary(latest)
      if (saved.name) await account.rename?.(id, saved.name)
    } catch (error) {
      log.debug('表情已保存到本地，收藏同步失败', error.message)
    }
  }

  function captionModelOf(cfg = getConfig()) {
    const m = cfg && cfg.stickers && cfg.stickers.captionModel
    return m && m.provider && m.model ? { provider: m.provider, model: m.model } : null
  }

  async function caption(buf, mime, hint) {
    try {
      const cfg = getConfig()
      const target = captionModelOf(cfg)

      if ((await canSeeImages(dsh, cfg, target)) === false) {
        log.debug('模型不支持看图，跳过表情起名')
        return { name: '', tags: [], noVision: true }
      }
      const ask = (extra = {}) =>
        generate({
          module: 'stickers',
          cfg,
          ...(target ? { model: target } : {}),
          system:
            '你给表情包起名字。只输出一行：不超过 12 个字的中文备注，描述这个表情表达的情绪或内容（例如「委屈巴巴的小猫」「得意地叉腰」）。然后空格，再写 1~3 个标签，从这些里挑：' +
            DEFAULT_TAGS.join('、') +
            '。格式：备注 #标签1 #标签2',
          text: hint ? `平台给的描述是「${hint}」。请看图起名。` : '请看图起名。',
          images: [{ data: buf.toString('base64'), mediaType: mime }],

          maxTokens: 1000,
          temperature: 0.2,
          ...extra,
        })
      let text = await ask()

      if (!text) {
        log.warn('看图起名：模型没给出文字，关掉思考、放大 token 预算重试一次')
        text = await ask({ reasoningEffort: 'off', maxTokens: 2500, temperature: 0.1 })
      }
      if (!text) log.warn('看图起名：重试后仍然没有文字')
      const line =
        text
          .split(/\r?\n/)
          .map((s) => s.trim())
          .find(Boolean) || ''
      const tags = [...line.matchAll(/#\s*([^\s#]+)/g)]
        .map((m) => m[1])
        .filter((t) => t.length <= 6)
        .slice(0, 3)
      const name = line
        .replace(/#\s*[^\s#]+/g, '')
        .replace(/[「」"'“”]/g, '')
        .trim()
        .slice(0, 12)
      return { name, tags }
    } catch (error) {
      log.warn('看图起名失败：', error.message)
      return { name: '', tags: [] }
    }
  }

  async function collect(el: Element, from: string, current = () => true) {
    const cfg = getConfig().stickers
    if (getConfig().debug) return { ok: false, reason: '调试模式，不收表情' }
    if (!cfg.enabled || !cfg.collect) return { ok: false, reason: '偷表情关着' }
    const now = Date.now()
    while (recent.length && now - recent[0] > 3600_000) recent.shift()
    if (recent.length >= cfg.maxPerHour) return { ok: false, reason: '这小时收够了' }
    const account = source()
    let buf
    try {
      buf = await readSticker(el, fileLimitBytes(getConfig()), account)
    } catch (error) {
      return { ok: false, reason: '下载失败：' + error.message }
    }
    if (
      disposed ||
      !current() ||
      recent.length >= cfg.maxPerHour ||
      !getConfig().stickers.collect ||
      (account && !account.active())
    )
      return { ok: false, reason: '收集已停止' }
    const { width, height } = imageSize(buf)
    if (!stickerSizeOk({ width, height, bytes: buf.length }, { maxSide: cfg.maxSide }))
      return {
        ok: false,
        reason: `尺寸不像表情（${width}x${height}，${Math.round(buf.length / 1024)}KB，上限 ${cfg.maxSide || 1024}px）`,
      }
    const md5 = createHash('md5').update(buf).digest('hex')
    const lib = loadLibrary()
    if (lib.items.some((i) => i.md5 === md5)) return { ok: false, reason: '已经有了' }
    const mime = mimeOf(buf)
    if (!mime.startsWith('image/')) return { ok: false, reason: '不是图片' }
    mkdirSync(directory, { recursive: true })
    const file = `collected-${md5}.${ext(mime)}`
    writeFileSync(join(directory, file), buf)
    const item = {
      md5,
      file,
      name: '',
      tags: [],
      from,
      at: now,
      width,
      height,
      bytes: buf.length,
      emojiId: '',
      accountId: '',
      revision: randomUUID(),
      summary: String(el.attrs.alt || '').replace(/[[\]]/g, ''),
      metadata: metadataOf(el),
    }
    recent.push(now)
    lib.items.push(item)
    saveLibrary(lib)
    await syncFavorite(item, account)
    if (disposed || !current() || (account && !account.active())) return { ok: true, item }
    log.info(`收了一张表情 ${md5.slice(0, 8)}（${width}x${height}）`)
    await trim()

    if (getConfig().stickers.caption) {
      caption(buf, mime, item.summary)
        .then(async ({ name, tags }) => {
          const l = loadLibrary()
          const it = l.items.find((i) => i.md5 === md5)
          if (!it || it.revision !== item.revision || disposed || !current()) return
          it.name = it.name || name || item.summary || '表情'
          it.tags = tags.length ? tags : it.tags
          saveLibrary(l)
          if (it.emojiId && it.name) {
            try {
              await accountFor(it)?.rename?.(it.emojiId, it.name)
            } catch (error) {
              log.warn('写回平台备注失败：', error.message)
            }
          }
          log.info(
            `表情 ${md5.slice(0, 8)} 起名「${it.name}」${it.tags.length ? ' #' + it.tags.join(' #') : ''}`,
          )
        })
        .catch((error) => log.warn('表情起名收尾出错：', error.message))
    }
    return { ok: true, item }
  }

  async function addFromBuffer(
    buf,
    { name = '', tags = [], from = 'manual', upload = true, element }: AddOptions = {},
  ) {
    if (disposed) return { ok: false, reason: '插件已卸载' }
    const account = upload ? source() : undefined
    const md5 = createHash('md5').update(buf).digest('hex')
    const lib = loadLibrary()
    const exist = lib.items.find((i) => i.md5 === md5)
    if (exist) {
      let touched = false
      if (name && !exist.name) {
        exist.name = String(name).slice(0, 12)
        touched = true
      }
      if (Array.isArray(tags) && tags.length && !(exist.tags || []).length) {
        exist.tags = tags
        touched = true
      }
      if (touched) saveLibrary(lib)
      return { ok: true, item: exist, existed: true, touched }
    }
    const mime = mimeOf(buf)
    if (!mime.startsWith('image/')) return { ok: false, reason: '不是图片' }
    mkdirSync(directory, { recursive: true })
    const file = `manual-${md5}.${ext(mime)}`
    writeFileSync(join(directory, file), buf)
    const { width, height } = imageSize(buf)
    const item = {
      md5,
      file,
      name: String(name).slice(0, 12),
      tags,
      from,
      metadata: metadataOf(element),
      at: Date.now(),
      width,
      height,
      bytes: buf.length,
      emojiId: '',
      accountId: '',
      revision: randomUUID(),
    }
    lib.items.push(item)
    saveLibrary(lib)
    await syncFavorite(item, account)
    return { ok: true, item }
  }

  async function trim() {
    const max = getConfig().stickers.maxLibrary
    for (let guard = 0; !disposed && guard < 20; guard++) {
      const items = loadLibrary().items
      if (items.length <= max) return
      const out = pickEvict(items)
      if (!out) return
      log.info(`表情库满了（上限 ${max}），清掉一张不常用的：${out.name || out.md5.slice(0, 8)}`)
      await remove(out.md5)
    }
  }

  function markUsed(md5) {
    const lib = loadLibrary()
    const it = lib.items.find((i) => i.md5 === md5)
    if (!it) return
    it.uses = (it.uses || 0) + 1
    it.lastUsed = Date.now()
    saveLibrary(lib)
  }

  async function remove(md5, { remote = true }: RemoveOptions = {}) {
    const lib = loadLibrary()
    const it = lib.items.find((i) => i.md5 === md5)
    if (!it) return { ok: false, reason: '没有这张' }
    const account = remote && it.emojiId ? accountFor(it) : undefined
    lib.items = lib.items.filter((row) => row.md5 !== md5)
    saveLibrary(lib)
    try {
      unlinkSync(stickerPath(it))
    } catch {}
    try {
      await account?.remove?.(it.emojiId)
    } catch (error) {
      log.warn('同步删除表情失败', error.message)
    }
    return { ok: true }
  }

  async function removeMany(md5s, { remote = true }: RemoveOptions = {}) {
    const list = [
      ...new Set(
        (Array.isArray(md5s) ? md5s : []).map((x) => String(x || '').trim()).filter(Boolean),
      ),
    ]
    if (!list.length) return { ok: false, removed: 0, message: '没选表情' }
    const found = loadLibrary().items.filter((i) => list.includes(i.md5))
    if (!found.length) return { ok: false, removed: 0, message: '这些表情已经不在库里了' }
    const gone = new Set(found.map((item) => item.md5))
    const fresh = loadLibrary()
    fresh.items = fresh.items.filter((item) => !gone.has(item.md5))
    saveLibrary(fresh)
    const targets = found.map((item) => ({
      item,
      account: remote && item.emojiId ? accountFor(item) : undefined,
    }))
    for (const item of found) {
      try {
        unlinkSync(stickerPath(item))
      } catch {}
    }
    let remoteFailed = 0
    for (const { item, account } of targets) {
      try {
        await account?.remove?.(item.emojiId)
      } catch (error) {
        remoteFailed++
        log.warn('同步删除表情失败', error.message)
      }
    }
    log.info(`批量删掉 ${found.length} 张表情${remote ? '' : '（平台收藏保留）'}`)
    return {
      ok: true,
      removed: found.length,
      remoteFailed,
      message: `删掉了 ${found.length} 张${remoteFailed ? `（${remoteFailed} 张没从 平台收藏删掉）` : ''}`,
    }
  }

  function rename(md5, name, tags) {
    const lib = loadLibrary()
    const it = lib.items.find((i) => i.md5 === md5)
    if (!it) return { ok: false }
    if (name !== undefined) it.name = String(name).trim().slice(0, 12)
    if (tags !== undefined)
      it.tags = [
        ...new Set(
          (Array.isArray(tags) ? tags : [])
            .map((t) => String(t).replace(/^#/, '').trim().slice(0, 8))
            .filter(Boolean),
        ),
      ].slice(0, 5)
    saveLibrary(lib)
    if (it.emojiId)
      accountFor(it)
        ?.rename?.(it.emojiId, it.name)
        .catch(() => {})
    return { ok: true, item: it }
  }

  function picture(md5: string) {
    const item = loadLibrary().items.find((row) => row.md5 === md5)
    if (!item || !existsSync(stickerPath(item))) return null
    const bytes = readFileSync(stickerPath(item))
    const type = mimeOf(bytes)
    return type.startsWith('image/') ? { bytes, type } : null
  }
  function elementFor(item): Element | null {
    const img = picture(item.md5)
    if (!img) return null
    return h.image('data:' + img.type + ';base64,' + img.bytes.toString('base64'), {
      ...source()?.attributes?.(item),
      ...item.metadata,
      sticker: true,
      alt: '[' + (item.name || '表情') + ']',
    })
  }

  let importing = null
  async function importFavorites({ limit = getConfig().stickers.maxLibrary }: ImportOptions = {}) {
    if (importing) return importing
    const account = source()
    const current = () => !disposed && account?.active() && source()?.selfId === account.selfId
    importing = (async () => {
      let urls
      try {
        if (!account?.list || !account.active())
          return { ok: false, message: '当前账号未提供收藏同步' }
        urls = await account.list(Math.max(1, Math.min(500, Number(limit) || 300)))
      } catch (error) {
        return { ok: false, message: '读不到机器人号的 平台收藏表情：' + error.message }
      }
      if (!current()) return { ok: false, message: '接收账号已改变' }
      let added = 0
      let existed = 0
      let failed = 0
      let firstError = ''
      const named = []
      for (const url of urls) {
        let buf
        try {
          buf = await readSticker(h.image(url), fileLimitBytes(getConfig()), account, {
            cache: false,
          })
        } catch (error) {
          failed++
          if (!firstError) firstError = error instanceof Error ? error.message : String(error)
          continue
        }
        if (!current()) return { ok: false, added, existed, failed, message: '接收账号已改变' }
        const md5 = createHash('md5').update(buf).digest('hex')
        if (loadLibrary().items.some((i) => i.md5 === md5)) {
          existed++
          continue
        }
        const r = await addFromBuffer(buf, { from: 'chat', upload: false })
        if (r.ok && !r.existed) {
          added++
          named.push({ md5, buf })
        } else if (r.existed) existed++
        else {
          failed++
          if (!firstError) firstError = r.reason || '无法保存表情'
        }
      }
      log.info(
        `从 平台收藏导入表情：新加 ${added} 张，已有 ${existed} 张${failed ? `，${failed} 张下不来（示例原因：${firstError || '未知错误'}）` : ''}`,
      )

      if (named.length && getConfig().stickers.caption) {
        ;(async () => {
          for (const { md5, buf } of named) {
            const { name, tags } = await caption(buf, mimeOf(buf), '')
            const l = loadLibrary()
            const it = l.items.find((i) => i.md5 === md5)
            if (!current()) break
            if (!it || it.name) continue
            it.name = name || '表情'
            if (tags.length) it.tags = tags
            saveLibrary(l)
          }
        })().catch((error) => log.warn('给导入的表情起名出错：', error.message))
      }
      return {
        ok: failed === 0 || added + existed > 0,
        added,
        existed,
        failed,
        total: urls.length,
        ...(firstError ? { sampleError: firstError } : {}),
        message: urls.length
          ? `平台收藏里有 ${urls.length} 张：新导入 ${added} 张，已经有 ${existed} 张${failed ? `，${failed} 张下载失败（原因示例：${firstError || '未知错误'}）` : ''}${added && getConfig().stickers.caption ? '。名字在后台慢慢起' : ''}`
          : '平台收藏里没有表情',
      }
    })().finally(() => {
      importing = null
    })
    return importing
  }

  let captionJob = null
  let disposed = false

  function captionStatus() {
    const t = captionModelOf(getConfig())
    const model = t ? t.provider + '/' + t.model : ''
    if (!captionJob)
      return { running: false, total: 0, done: 0, ok: 0, failed: 0, skipped: 0, message: '', model }
    return {
      running: captionJob.running,
      total: captionJob.total,
      done: captionJob.done,
      ok: captionJob.ok,
      failed: captionJob.failed,
      skipped: captionJob.skipped,
      startedAt: captionJob.startedAt,
      current: captionJob.current,
      last: captionJob.last,
      canceled: Boolean(captionJob.cancel),
      message: captionJob.message,
      model,
    }
  }

  function captionCancel() {
    if (!captionJob || !captionJob.running) return { running: false, message: '没有在跑的任务' }
    captionJob.cancel = true
    return { running: true, message: '这一张跑完就停' }
  }

  function dispose() {
    disposed = true
    if (captionJob && captionJob.running) {
      captionJob.cancel = true
      captionJob.message = '模块重载，这一轮先停了'
      log.info('表情库批量起名：模块卸载，停止后台任务')
    }
  }

  function captionTargets({ all = false }: CaptionOptions = {}) {
    const items = loadLibrary().items.filter((i) => existsSync(stickerPath(i)))
    return all ? items : items.filter((i) => !String(i.name || '').trim() || !(i.tags || []).length)
  }

  async function captionLibrary({ all = false, limit = 0 }: CaptionOptions = {}) {
    if (disposed) return { ok: false, message: '模块重载了，重新打开面板再试' }
    if (captionJob && captionJob.running)
      return {
        ok: false,
        message: '上一轮还在跑，等它跑完（或者点「停」）',
        status: captionStatus(),
      }
    const target = captionModelOf(getConfig())
    if ((await canSeeImages(dsh, getConfig(), target)) === false) {
      return {
        ok: false,
        message: target
          ? '「起名用的模型」' +
            target.provider +
            '/' +
            target.model +
            ' 看不了图，起不了名字：换一个能看图的模型，或者把它清空、改用聊天模型'
          : '当前模型看不了图，起不了名字：面板「模型」里把「视觉能力」改成「支持」，或者换一个能看图的模型',
      }
    }
    let queue = captionTargets({ all })
    const cap = Math.max(0, Number(limit) || 0)
    if (cap) queue = queue.slice(0, cap)
    if (!queue.length)
      return {
        ok: true,
        total: 0,
        message: all ? '表情库里还没有表情' : '每张都有名字和标签了（想全部重做就勾「全部重做」）',
      }
    const job = {
      running: true,
      total: queue.length,
      done: 0,
      ok: 0,
      failed: 0,
      skipped: 0,
      startedAt: Date.now(),
      current: '',
      last: '',
      cancel: false,
      all,
      message: '',
    }
    captionJob = job
    log.info(
      `开始给 ${queue.length} 张表情补名字（${all ? '全部重做' : '只补空缺'}${target ? '，模型 ' + target.provider + '/' + target.model : ''}）`,
    )
    ;(async () => {
      let streak = 0
      for (const want of queue) {
        if (job.cancel) break
        if (streak >= 5) {
          job.message = `连续失败 ${streak} 张，先停了（模型或网络有问题）`
          break
        }

        await new Promise((r) => setTimeout(r, 350))
        if (job.cancel) break

        const it = loadLibrary().items.find((i) => i.md5 === want.md5)
        if (!it || (!all && String(it.name || '').trim() && (it.tags || []).length)) {
          job.skipped++
          job.done++
          continue
        }
        job.current = it.name || it.md5.slice(0, 8)
        let buf
        try {
          buf = readFileSync(stickerPath(it))
        } catch (error) {
          job.failed++
          job.done++
        }
        if (!buf) continue
        const { name, tags, noVision } = await caption(buf, mimeOf(buf), it.summary || '')
        if (job.cancel || disposed) break
        if (!name) {
          job.failed++
          job.done++

          if (noVision) {
            job.message = '模型看不了图，先停了：换一个能看图的模型再试'
            break
          }
          streak++
          continue
        }
        streak = 0
        const l = loadLibrary()
        const cur = l.items.find((i) => i.md5 === it.md5)
        if (!cur) {
          job.skipped++
          job.done++
          continue
        }
        cur.name = name
        if (tags.length) cur.tags = tags
        saveLibrary(l)
        if (cur.emojiId) {
          try {
            await accountFor(cur)?.rename?.(cur.emojiId, cur.name)
          } catch (error) {
            log.warn('写回平台备注失败：', error.message)
          }
        }
        job.ok++
        job.last = cur.name
        job.done++
      }
      job.running = false
      job.current = ''
      if (!job.message)
        job.message =
          (job.cancel ? '停下来了：这轮' : '整理完了：') +
          `起了 ${job.ok} 张名字，跳过 ${job.skipped} 张，失败 ${job.failed} 张`
      log.info(job.message)
    })().catch((error) => {
      job.running = false
      job.message = '出错了：' + error.message
      log.warn('批量起名出错：', error.message)
    })
    return {
      ok: true,
      total: queue.length,
      started: true,
      status: captionStatus(),
      message: `开始给 ${queue.length} 张表情起名字（后台跑，可以关掉面板）`,
    }
  }

  return {
    importFavorites,
    collect,
    addFromBuffer,
    remove,
    removeMany,
    rename,
    elementFor,
    picture,
    stickerPath,
    markUsed,
    trim,
    captionLibrary,
    captionStatus,
    captionCancel,
    captionTargets,
    dispose,
    library: loadLibrary,
    match: (q) => matchSticker(loadLibrary().items, q),
    pickForReply: (t) => pickForReply(loadLibrary().items, t),
  }
}
