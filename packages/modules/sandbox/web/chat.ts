import type { SandboxMessage, SandboxSnapshot } from '../protocol.ts'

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
kind.onchange = () => {
  cursor = -1
  suggest()
  for (const row of rows.values()) row.hidden = row.dataset.kind !== kind.value
  log.scrollTop = log.scrollHeight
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
  const xml = new DOMParser().parseFromString('<message>' + message.content + '</message>', 'application/xml')
  if (xml.querySelector('parsererror')) { bubble.textContent = message.content; return }
  function render(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) { bubble.append(node.textContent || ''); return }
    if (!(node instanceof Element)) return
    const tag = node.localName, src = node.getAttribute('src') || '', title = node.getAttribute('title') || '附件'
    if (['img','image','file'].includes(tag)) {
      const local = src.startsWith(location.origin + '/_sandbox/assets/')
      if (tag !== 'file' && (local || /^data:image\/(png|jpeg|webp|gif);base64,/i.test(src))) { const img = document.createElement('img'); img.src = src; img.alt = title; bubble.append(img) }
      else if (local) { const a = document.createElement('a'); a.href = src; a.download = title; a.textContent = title; bubble.append(a) }
      else bubble.append('[' + title + ']')
    } else if (tag === 'at') bubble.append('@' + (node.getAttribute('id') === self.id ? self.name : node.getAttribute('id')))
    else if (tag === 'br') bubble.append('\n')
    else if (tag === 'text' && node.hasAttribute('content')) bubble.append(node.getAttribute('content') || '')
    else if (['audio','voice','video'].includes(tag)) bubble.append(tag === 'video' ? '[视频]' : '[语音]')
    else node.childNodes.forEach(render)
  }
  render(xml.documentElement)
}

function append(message: SandboxMessage) {
  const row = document.createElement('div')
  row.dataset.kind = message.channelId.startsWith('dm-') ? 'private' : 'group'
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
  else log.append(row)
  rows.set(message.id, row)
}

const stream = new EventSource('/_sandbox/stream')
stream.addEventListener('snapshot', event => {
  const state: SandboxSnapshot = JSON.parse(event.data)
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
