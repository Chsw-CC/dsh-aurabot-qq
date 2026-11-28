import type { SandboxMessage, SandboxSnapshot } from '../protocol.ts'

function applyAppearance() {
  let values = new URLSearchParams(location.hash.slice(1))
  try {
    if (values.has('mode')) localStorage.setItem('aurabot.sandbox.appearance', values.toString())
    else values = new URLSearchParams(localStorage.getItem('aurabot.sandbox.appearance') || '')
  } catch {}
  document.documentElement.dataset.mode = values.get('mode') || 'auto'
  document.documentElement.dataset.palette = values.get('palette') || 'lilac'
}
applyAppearance()
window.addEventListener('hashchange', applyAppearance)

const log = document.querySelector<HTMLElement>('#log')!
const form = document.querySelector<HTMLFormElement>('#send')!
const input = form.querySelector<HTMLInputElement>('#text')!
const kind = document.querySelector<HTMLSelectElement>('#kind')!
const nick = document.querySelector<HTMLInputElement>('#name')!
const button = form.querySelector<HTMLButtonElement>('button[type=submit]')!
const status = document.querySelector<HTMLElement>('#status')!
const endpoint = document.querySelector<HTMLElement>('#endpoint')!
const rows = new Map<string, HTMLElement>()

const picker = document.querySelector<HTMLInputElement>('#files')!
const tray = document.querySelector<HTMLElement>('#attachments')!
const mention = document.querySelector<HTMLButtonElement>('#mention')!
let self = { id: '', name: '' }
let files: File[] = []
let previews: string[] = []
let cursor = -1, draft = ''
const historyKey = () => 'aurabot.sandbox.history.' + kind.value
function history(): string[] {
  try { const items = JSON.parse(localStorage.getItem(historyKey()) || '[]'); return Array.isArray(items) ? items : [] } catch { return [] }
}
function showFiles() {
  previews.forEach(url => URL.revokeObjectURL(url)); previews = []; tray.replaceChildren()
  files.forEach((file, i) => {
    const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = file.name + ' ×'; remove.title = '移除 ' + file.name
    if (/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { const img = document.createElement('img'); img.alt = ''; img.src = URL.createObjectURL(file); previews.push(img.src); remove.prepend(img) }
    remove.onclick = () => { files.splice(i,1); showFiles() }; tray.append(remove)
  })
}
function addFiles(list: FileList | null) {
  const next = files.concat(Array.from(list || []))
  if (next.length > 5 || next.reduce((n,f) => n + f.size, 0) > 5 * 1024 * 1024) { status.textContent = '一次最多发送 5 个附件，共 5 MB'; return }
  files = next; showFiles()
}
picker.onchange = () => { addFiles(picker.files); picker.value = '' }
document.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() })
document.addEventListener('drop', e => { if (e.dataTransfer?.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files) } })
input.onpaste = e => {
  if (e.clipboardData?.files.length) { e.preventDefault(); addFiles(e.clipboardData.files); return }
  const text = e.clipboardData?.getData('text/plain')?.trim()
  if (/^file:\/\/\//i.test(text || '')) {
    e.preventDefault()
    status.textContent = '选择这个本地文件后即可预览和发送'
    picker.click()
  }
}
const suggest = () => { mention.hidden = kind.value !== 'group' || !self.id || !/@[^\s@]*$/.test(input.value.slice(0, input.selectionStart ?? 0)); mention.textContent = '@' + self.name }
mention.onclick = () => { const at = input.selectionStart ?? input.value.length; input.setRangeText('@' + self.name + ' ', input.value.lastIndexOf('@', at - 1), at, 'end'); mention.hidden = true; input.focus() }
input.oninput = () => { cursor = -1; suggest() }
try { if (sessionStorage.getItem('aurabot.sandbox.room') === 'private') kind.value = 'private' } catch {}
kind.onchange = () => {
  try { sessionStorage.setItem('aurabot.sandbox.room', kind.value) } catch {}
  cursor = -1
  suggest()
  connect()
}
input.onkeydown = e => {
  if (e.isComposing) return
  if (!mention.hidden && ['Tab','Enter'].includes(e.key)) { e.preventDefault(); mention.click(); return }
  if (e.key === 'Escape') { mention.hidden = true; return }
  if (!['ArrowUp','ArrowDown'].includes(e.key)) return
  const items = history(); if (!items.length || cursor < 0 && e.key === 'ArrowDown') return
  e.preventDefault(); if (cursor < 0) { draft = input.value; cursor = items.length }
  cursor = Math.max(0, Math.min(items.length, cursor + (e.key === 'ArrowUp' ? -1 : 1)))
  input.value = cursor === items.length ? draft : items[cursor]; suggest()
}
function renderMessage(bubble: HTMLElement, message: SandboxMessage) {
  if (message.direction === 'in' && !message.rich) { bubble.textContent = message.content; return }
  function render(node: NonNullable<SandboxMessage['elements']>[number]) {
    const tag = node.type, attrs = node.attrs
    if (['image','voice','video','file'].includes(tag)) {
      const src = String(attrs.url || '')
      const label = String(attrs.name || attrs.title || ({ image:'图片', voice:'语音', video:'视频', file:'附件' }[tag]))
      let url: URL
      try { url = new URL(src, location.href) } catch { bubble.append('[' + label + '不可用]'); return }
      if (!src || !['http:', 'https:'].includes(url.protocol)) { bubble.append('[' + label + '不可用]'); return }
      const link = document.createElement('a')
      link.href = url.href; link.textContent = label; link.target = '_blank'; link.rel = 'noopener noreferrer'
      if (url.origin === location.origin) link.download = label
      if (tag === 'file') { bubble.append(link); return }
      const media = tag === 'image' ? document.createElement('img') : document.createElement(tag === 'video' ? 'video' : 'audio')
      if (media instanceof HTMLImageElement) { media.alt = label; media.loading = 'lazy'; media.referrerPolicy = 'no-referrer' }
      else { media.controls = true; media.preload = 'metadata'; media.setAttribute('aria-label', label) }
      media.onerror = () => { link.textContent = label + '无法预览 · 打开附件'; media.replaceWith(link) }
      media.src = url.href
      bubble.append(media)
    } else if (tag === 'at') bubble.append('@' + (attrs.id === self.id ? self.name : String(attrs.name || attrs.id || '')))
    else if (tag === 'br') bubble.append('\n')
    else if (tag === 'text') bubble.append(String(attrs.content || ''))
    else if (tag === 'quote') bubble.append('[引用消息] ')
    else node.children?.forEach(render)
  }
  message.elements?.forEach(render)
  if (!bubble.hasChildNodes()) bubble.textContent = '此消息暂不支持预览'
}

function append(message: SandboxMessage, prepend = false) {
  const row = document.createElement('div')
  row.dataset.id = message.id
  row.dataset.kind = message.kind
  row.hidden = row.dataset.kind !== kind.value
  row.className = 'row ' + (message.direction === 'out' ? 'out' : 'me')
  const who = document.createElement('span')
  who.className = 'who'
  who.textContent = message.userName
  const bubble = document.createElement('div')
  bubble.className = 'bubble'
  renderMessage(bubble, message)
  row.append(who, bubble)
  const previous = rows.get(message.id)
  if (previous) previous.replaceWith(row)
  else if (prepend) log.prepend(row)
  else log.append(row)
  rows.set(message.id, row)
}

const earlier = document.querySelector<HTMLButtonElement>('#earlier')!
let snapshotVersion = 0
earlier.onclick = async () => {
  const before = log.firstElementChild?.getAttribute('data-id')
  if (!before) return
  const version = snapshotVersion
  earlier.disabled = true
  try {
    const res = await fetch('/_sandbox/history?before=' + encodeURIComponent(before) + '&kind=' + kind.value)
    if (!res.ok) throw Error()
    const page: Pick<SandboxSnapshot, 'messages' | 'hasEarlier'> = await res.json()
    if (version !== snapshotVersion) return
    const height = log.scrollHeight
    for (const message of page.messages.reverse()) if (!rows.has(message.id)) append(message, true)
    log.scrollTop += log.scrollHeight - height
    earlier.hidden = !page.hasEarlier
  } catch { status.textContent = '历史消息加载失败，可重新加载' }
  finally { earlier.disabled = false }
}

let stream: EventSource
function connect() {
  stream?.close()
  snapshotVersion++
  earlier.hidden = true
  log.replaceChildren()
  rows.clear()
  stream = new EventSource('/_sandbox/stream?kind=' + kind.value)
  stream.addEventListener('snapshot', event => {
    const state: SandboxSnapshot = JSON.parse(event.data)
    snapshotVersion++
    earlier.hidden = !state.hasEarlier
    log.replaceChildren()
    rows.clear()
    self = state.self
    endpoint.textContent = state.url
    if (!nick.value) nick.value = state.user.name
    for (const message of state.messages) append(message)
    log.scrollTop = log.scrollHeight
  })
  stream.onopen = () => { status.textContent = '已连接' }
  stream.onerror = () => { status.textContent = '连接中断，正在重连' }
  stream.onmessage = event => {
    append(JSON.parse(event.data))
    log.scrollTop = log.scrollHeight
  }
  stream.addEventListener('change', event => {
    const change: { message: SandboxMessage; deleted: boolean } = JSON.parse(event.data)
    if (!change.deleted) return append(change.message)
    rows.get(change.message.id)?.remove()
    rows.delete(change.message.id)
  })
}
connect()

form.addEventListener('submit', async event => {
  event.preventDefault()
  const text = input.value.trim()
  if ((!text && !files.length) || button.disabled) return
  const sending = [...files]
  button.disabled = true
  try {
    const uploads = await Promise.all(sending.map(file => new Promise<{ name: string; data: string }>((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve({ name: file.name, data: String(reader.result) }); reader.onerror = reject; reader.readAsDataURL(file)
    })))
    const response = await fetch('/_sandbox/send', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, files: uploads, mention: text.includes('@' + self.name) ? self.id : undefined, kind: kind.value, userName: nick.value.trim() || undefined }) })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    if (text) { try { const items = history(); if (items.at(-1) !== text) localStorage.setItem(historyKey(), JSON.stringify([...items, text].slice(-80))) } catch {} }
    files = files.filter(f => !sending.includes(f)); showFiles(); cursor = -1; mention.hidden = true
    if (input.value.trim() === text) input.value = ''
    status.textContent = '已发送'
  } catch {
    status.textContent = '发送失败，请重试'
  } finally {
    button.disabled = false
    input.focus()
  }
})
