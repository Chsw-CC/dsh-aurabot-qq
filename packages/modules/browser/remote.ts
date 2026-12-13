import { randomUUID } from 'node:crypto'
import type { Page, CDPSession, Frame } from 'puppeteer-core'
import type { PluginContext } from '../../../src/types/plugin/ctx.ts'
import type { BrowserInteraction, BrowserInteractionOptions } from '../../sdk/types/services.js'
import { isHostOwner, isLanAddress } from '../../../src/core/runtime/host-owner.ts'

type Outcome = Awaited<BrowserInteraction['done']>
const idle = 300000
const lease = 12000

function allowed(ctx: PluginContext, req: any) {
  if (!isHostOwner(ctx.harness, req)) return false
  try {
    const { origin, host } = req.headers
    const url = new URL(origin)
    if (url.origin !== origin || url.host !== host) return false
    if (url.protocol === 'https:') return true
    if (url.protocol !== 'http:') return false
    if (['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return true
    const local = req.socket?.localAddress?.replace(/^::ffff:/i, '')
    return isLanAddress(url.hostname) && url.hostname === local
  } catch {
    return false
  }
}

function session(
  ctx: PluginContext,
  page: Page,
  opts: BrowserInteractionOptions,
  remove: () => void,
) {
  const id = randomUUID()
  const initial = new URL(page.url())
  const origin = initial.origin
  if (initial.protocol !== 'https:' || initial.username || initial.password)
    throw Error('只接受 HTTPS 验证页面')
  const deadline = Date.now() + Math.min(600000, Math.max(1000, opts.timeoutMs || 600000))
  const expiry = () => Math.min(deadline, lastAction + idle)
  const title = opts.title.slice(0, 64)
  const done = Promise.withResolvers<Outcome>()
  let lastAction = Date.now(),
    heartbeat = 0,
    controller = '',
    outcome: Outcome | undefined
  let cdp: CDPSession | undefined,
    image = '',
    seq = 0,
    lastFrame = 0,
    pressed = false,
    checking = false
  let wake: (() => void) | undefined
  let chain = Promise.resolve()
  let waiting = false
  function serial<T>(fn: () => Promise<T>) {
    const job = chain.then(fn)
    chain = job.then(
      () => {},
      () => {},
    )
    return job
  }
  function valid() {
    if (outcome || page.isClosed()) return false
    try {
      const current = new URL(page.url())
      return (
        current.protocol === 'https:' &&
        current.origin === origin &&
        !current.username &&
        !current.password
      )
    } catch {
      return false
    }
  }
  function navigate(frame: Frame) {
    if (frame === page.mainFrame() && !valid()) finish('closed')
  }
  const aborted = () => finish('closed')
  const popup = (p: Page | null) => {
    void p?.close().catch(() => {})
  }
  page.on('framenavigated', navigate)
  page.on('popup', popup)
  page.once('close', aborted)
  opts.signal?.addEventListener('abort', aborted, { once: true })
  async function stop() {
    const client = cdp
    cdp = undefined
    controller = ''
    image = ''
    wake?.()
    if (!client) return
    await client.send('Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => {})
    if (pressed)
      await client
        .send('Input.dispatchMouseEvent', {
          type: 'mouseReleased',
          button: 'left',
          x: 0,
          y: 0,
          clickCount: 1,
        })
        .catch(() => {})
    pressed = false
    await client.send('Page.stopScreencast').catch(() => {})
    await client.detach().catch(() => {})
  }
  function finish(result: Outcome) {
    if (outcome) return
    outcome = result
    cancelTimer()
    wake?.()
    opts.signal?.removeEventListener('abort', aborted)
    page.off('close', aborted)
    page.off('popup', popup)
    page.off('framenavigated', navigate)
    void serial(async () => {
      await stop()
      remove()
      done.resolve(result)
    })
  }
  async function check() {
    if (checking || outcome) return
    checking = true
    try {
      if (!valid()) return finish('closed')
      if ((await opts.check()) && valid()) finish('completed')
    } catch {
    } finally {
      checking = false
    }
  }
  const cancelTimer = ctx.setInterval(
    () => {
      if (Date.now() >= expiry()) return finish('timeout')
      if (!valid()) return finish('closed')
      if (controller && Date.now() - heartbeat > lease)
        void serial(async () => {
          if (Date.now() - heartbeat > lease) await stop()
        })
      void check()
    },
    1200,
    '等待网页验证',
  )
  async function start() {
    if (Date.now() >= expiry()) {
      finish('timeout')
      throw Error('已过期')
    }
    if (controller && Date.now() - heartbeat < lease) throw Error('另一个窗口正在操作此页面')
    await stop()
    const client = await page.createCDPSession()
    cdp = client
    client.on('Page.screencastFrame', ({ sessionId, data }) => {
      void client.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
      if (client !== cdp || !valid()) return
      image = data
      seq++
      wake?.()
    })
    try {
      const { frameTree } = await client.send('Page.getFrameTree')
      client.on('Fetch.requestPaused', (event) => {
        const requestId = event.requestId
        let permitted = event.frameId !== frameTree.frame.id
        if (!permitted && URL.canParse(event.request.url)) {
          const url = new URL(event.request.url)
          permitted =
            url.protocol === 'https:' && url.origin === origin && !url.username && !url.password
        }
        void (
          permitted
            ? client.send('Fetch.continueRequest', { requestId })
            : client.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
        ).catch(() => {})
      })
      await client.send('Fetch.enable', {
        patterns: [{ resourceType: 'Document', requestStage: 'Request' }],
      })
      await client.send('Page.setDownloadBehavior', { behavior: 'deny' })
      await client.send('Page.setInterceptFileChooserDialog', { enabled: true })
      await client.send('Page.startScreencast', { format: 'jpeg', quality: 75 })
      if (!valid()) throw Error()
      controller = randomUUID()
      lastAction = heartbeat = Date.now()
      return { ok: true, token: controller, title, origin, expires: expiry() }
    } catch {
      await stop()
      throw Error('无法连接验证页面')
    }
  }
  async function input(ev: any) {
    if (!valid() || !cdp) throw Error('验证页面已关闭')
    const { type, x, y } = ev
    if (type === 'text' && typeof ev.text === 'string' && ev.text.length <= 128) {
      await cdp.send('Input.insertText', { text: ev.text })
    } else if (
      type === 'key' &&
      [
        'Tab',
        'Enter',
        'Backspace',
        'Delete',
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'ArrowDown',
        'Escape',
      ].includes(ev.key)
    ) {
      await page.keyboard.press(ev.key)
    } else {
      const w = page.viewport()?.width,
        h = page.viewport()?.height
      if (!w || !h || ![x, y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1))
        throw Error('坐标无效')
      const coords = { x: x * (w - 1), y: y * (h - 1) }
      if (type === 'wheel' && Number.isFinite(ev.delta)) {
        await cdp.send('Input.dispatchMouseEvent', {
          ...coords,
          type: 'mouseWheel',
          deltaX: 0,
          deltaY: Math.min(1000, Math.max(-1000, ev.delta)),
        })
      } else {
        if (!['down', 'move', 'up'].includes(type)) throw Error('操作无效')
        if (type === 'down') pressed = true
        if (type === 'up') pressed = false
        await cdp.send('Input.dispatchMouseEvent', {
          ...coords,
          type: type === 'down' ? 'mousePressed' : type === 'up' ? 'mouseReleased' : 'mouseMoved',
          button: pressed || type === 'up' ? 'left' : 'none',
          buttons: pressed ? 1 : 0,
          clickCount: type === 'move' ? 0 : 1,
        })
      }
    }
    lastAction = Date.now()
  }
  function assertController(token: string) {
    if (
      !valid() ||
      Date.now() >= expiry() ||
      !controller ||
      controller !== token ||
      Date.now() - heartbeat > lease
    )
      throw Error('操作凭证已失效，请重新连接')
    heartbeat = Date.now()
  }
  async function handle(data: any) {
    if (data.action === 'frame') {
      assertController(data.token)
      if (waiting) throw Error('画面请求重复')
      waiting = true
      try {
        const wait = 65 - (Date.now() - lastFrame)
        if (wait > 0) await new Promise((r) => setTimeout(r, wait))
        if (!image || data.seq === seq)
          await new Promise<void>((resolve) => {
            const timer = setTimeout(() => wake?.(), 900)
            wake = () => {
              clearTimeout(timer)
              wake = undefined
              resolve()
            }
          })
        if (outcome) return { ok: true, outcome }
        assertController(data.token)
        lastFrame = Date.now()
        return { ok: true, seq, image: data.seq === seq ? '' : image, expires: expiry() }
      } finally {
        waiting = false
      }
    }
    return serial(async () => {
      if (data.action === 'attach' && valid()) return start()
      assertController(data.token)
      switch (data.action) {
        case 'input':
          if (!Array.isArray(data.events) || data.events.length > 32) throw Error('输入无效')
          for (const ev of data.events) await input(ev)
          break
        case 'check':
          await check()
          break
        case 'release':
          await stop()
          break
        case 'cancel':
          finish('cancelled')
          break
        default:
          throw Error('操作无效')
      }
      return { ok: true, outcome }
    })
  }
  const interaction: BrowserInteraction = {
    id,
    done: done.promise,
    cancel: () => finish('cancelled'),
  }
  return {
    interaction,
    handle,
    info: () => ({ id, title, origin, expires: expiry(), connected: !!controller }),
  }
}

export function createRemoteBrowser(ctx: PluginContext, pages: Map<Page, number>) {
  const pending = new Map<string, ReturnType<typeof session>>()
  const inUse = new Set<Page>()
  const recent = new Map<string, Outcome>()
  function requestInteraction(page: Page, opts: BrowserInteractionOptions) {
    opts.signal?.throwIfAborted()
    if (
      !ctx.scope.isActive ||
      !pages.has(page) ||
      page.isClosed() ||
      !page.viewport() ||
      inUse.has(page)
    )
      throw Error('需要一个空闲的托管页面和固定视口')
    const s = session(ctx, page, opts, () => {
      inUse.delete(page)
      if (pages.has(page)) pages.set(page, Date.now())
    })
    const ticket = s.interaction
    pending.set(ticket.id, s)
    inUse.add(page)
    void ticket.done.then((outcome) => {
      pending.delete(ticket.id)
      recent.set(ticket.id, outcome)
      if (recent.size > 32) recent.delete(recent.keys().next().value!)
    })
    return ticket
  }
  ctx.server?.post(
    '/browser/interaction',
    async (req) => {
      if (!allowed(ctx, req))
        return {
          ok: false,
          message: '请从本机或「全局设置 → 局域网访问」中的 Pocket 入口登录 DSH 所有者控制台',
        }
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')
        return { ok: false, message: '请从控制台发起远程操作' }
      let data
      try {
        data = JSON.parse((await ctx.server.raw(req, 16384)).toString('utf8'))
        if (!data || typeof data.action !== 'string') throw Error()
      } catch {
        return { ok: false, message: '请求格式无效' }
      }
      if (!isHostOwner(ctx.harness, req)) return { ok: false, message: '控制台登录已失效' }
      if (data.action === 'list')
        return { ok: true, items: Array.from(pending.values(), (s) => s.info()) }
      const s = pending.get(data.id)
      if (!s) return { ok: true, outcome: recent.get(data.id) || 'closed' }
      const response = await s.handle(data).catch(() => ({
        ok: false,
        message:
          data.action === 'attach'
            ? '页面已由其他窗口接管，或暂时无法连接'
            : '连接已结束，请重新接管页面',
      }))
      if (!allowed(ctx, req)) return { ok: false, message: '控制台登录已失效' }
      return { ...response, now: Date.now() }
    },
    { access: 'panel' },
  )
  return {
    requestInteraction,
    inUse: (page: Page) => inUse.has(page),
    async dispose() {
      await Promise.all(
        Array.from(pending.values(), ({ interaction }) => {
          interaction.cancel()
          return interaction.done
        }),
      )
      recent.clear()
    },
  }
}
