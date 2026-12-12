import { microphoneButton } from './microphone.ts'
import type { SandboxMessage, SandboxSnapshot } from '../protocol.ts'
import type { Element as MessageElement } from '../../../../src/types/core/element.ts'

declare const markdownit: (options: { html: boolean }) => { render(source: string): string }
const markdown = markdownit({ html: false })

function markdownSource(node: MessageElement): string {
  if (node.type === 'text') return String(node.attrs.content ?? '')
  if (node.type === 'br') return '\n'
  return (node.children ?? []).map(markdownSource).join('')
}

function applyAppearance(values: URLSearchParams) {
  const scheme = values.get('scheme') || 'default'
  const mode = values.get('mode') === 'dark' ? 'dark' : 'light'
  const root = document.documentElement
  const adaptive = (root.dataset.adaptiveSchemes || '').split(' ').includes(scheme)
  root.dataset.scheme = adaptive ? scheme + '-' + mode : scheme
  document.documentElement.dataset.accent = values.get('accent') || 'ink'
}
const applyHash = () => applyAppearance(new URLSearchParams(location.hash.slice(1)))
applyHash()
window.addEventListener('hashchange', applyHash)
window.addEventListener('message', (e) => {
  if (window.parent !== window && e.source === parent && e.data?.type === 'aurabot:theme')
    applyAppearance(
      new URLSearchParams({ scheme: e.data.scheme, mode: e.data.mode, accent: e.data.accent }),
    )
})

const log = document.querySelector<HTMLElement>('#log')!
const form = document.querySelector<HTMLFormElement>('#send')!
const input = form.querySelector<HTMLInputElement>('#text')!
const conversations = document.querySelector<HTMLElement>('#conversations')!
const roomTitle = document.querySelector<HTMLElement>('#room-title')!
const memberCount = document.querySelector<HTMLElement>('#member-count')!
const groupSpeakers = document.querySelector<HTMLElement>('#group-speakers')!
const addUser = document.querySelector<HTMLButtonElement>('#add-user')!
const suggestions = document.querySelector<HTMLElement>('#suggestions')!
const reply = document.querySelector<HTMLElement>('#reply')!

type RoomKind = 'group' | 'private'
type SandboxUser = { id: string; name: string }
let usersList: SandboxUser[] = [{ id: 'admin', name: 'Admin' }]
let activeKind: RoomKind = 'group'
let activeUserId = 'admin'
let groupSpeakerId = 'admin'

function closeMenu() {
  document.querySelector('.message-menu')?.remove()
}
document.addEventListener('pointerdown', (e) => {
  if (!(e.target as Element).closest('.message-menu')) closeMenu()
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMenu()
})
window.addEventListener('resize', closeMenu)
let quoteId = ''
function setQuote(id = '', summary = '') {
  quoteId = id
  reply.hidden = !id
  reply.querySelector('span')!.textContent = summary
}
reply.querySelector('button')!.onclick = () => setQuote()
function currentActorId() {
  return activeKind === 'group' ? groupSpeakerId : activeUserId
}
function query() {
  return new URLSearchParams({ kind: activeKind, userId: currentActorId() }).toString()
}

const button = form.querySelector<HTMLButtonElement>('button[type=submit]')!
const status = document.querySelector<HTMLElement>('#status')!

const rows = new Map<string, HTMLElement>()

const picker = document.querySelector<HTMLInputElement>('#files')!
const tray = document.querySelector<HTMLElement>('#attachments')!
const mention = document.querySelector<HTMLButtonElement>('#mention')!
let self = { id: '', name: '' }
let files: File[] = []
let previews: string[] = []
let cursor = -1,
  draft = ''
const historyKey = () => 'aurabot.sandbox.history.' + query()
function history(): string[] {
  try {
    const items = JSON.parse(localStorage.getItem(historyKey()) || '[]')
    return Array.isArray(items) ? items : []
  } catch {
    return []
  }
}
function showFiles() {
  previews.forEach((url) => URL.revokeObjectURL(url))
  previews = []
  tray.replaceChildren()
  files.forEach((file, i) => {
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.textContent = file.name + ' ×'
    remove.title = '移除 ' + file.name
    if (/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      const img = document.createElement('img')
      img.alt = ''
      img.src = URL.createObjectURL(file)
      previews.push(img.src)
      remove.prepend(img)
    }
    remove.onclick = () => {
      files.splice(i, 1)
      showFiles()
    }
    tray.append(remove)
  })
}
function addFiles(list: FileList | File[] | null) {
  const next = files.concat(Array.from(list || []))
  if (next.length > 5 || next.reduce((n, f) => n + f.size, 0) > 5 * 1024 * 1024) {
    status.textContent = '一次最多发送 5 个附件，共 5 MB'
    return
  }
  files = next
  showFiles()
}
const cancelRecording = microphoneButton(
  document.querySelector<HTMLButtonElement>('#record')!,
  document.querySelector<HTMLElement>('#record-status')!,
  (file) => addFiles([file]),
)
picker.onchange = () => {
  addFiles(picker.files)
  picker.value = ''
}
function clipboardFiles(data: DataTransfer | null): File[] {
  if (!data) return []
  const found: File[] = []
  for (const item of Array.from(data.items || [])) {
    if (item.kind !== 'file') continue
    const file = item.getAsFile()
    if (file) found.push(file)
  }
  if (!found.length && data.files?.length) found.push(...Array.from(data.files))
  const extMap: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
  }
  const stamp = Date.now()
  return found.map((file, idx) => {
    if (file.name && file.name.trim()) return file
    const ext = extMap[file.type] || ''
    const label = file.type.startsWith('image/') ? 'pasted-image' : 'pasted-file'
    return new File([file], `${label}-${stamp}-${idx + 1}${ext}`, {
      type: file.type,
      lastModified: file.lastModified || stamp,
    })
  })
}
form.addEventListener('paste', (e) => {
  const pasted = clipboardFiles(e.clipboardData)
  if (!pasted.length) return
  addFiles(pasted)
  if (!e.clipboardData?.getData('text/plain')) e.preventDefault()
})
document.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
})
document.addEventListener('drop', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return
  e.preventDefault()
  if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files)
})
const suggest = () => {
  mention.hidden =
    activeKind !== 'group' ||
    !self.id ||
    !/@[^\s@]*$/.test(input.value.slice(0, input.selectionStart ?? 0))
  mention.textContent = '@' + self.name
}
mention.onclick = () => {
  const at = input.selectionStart ?? input.value.length
  input.setRangeText('@' + self.name + ' ', input.value.lastIndexOf('@', at - 1), at, 'end')
  mention.hidden = true
  input.focus()
}
let commandRequest = 0
let catalog: { name: string; description?: string }[] = []
async function showCommands() {
  const version = ++commandRequest
  const match = /^\/([^\s]*)$/.exec(input.value)
  const load = suggestions.hidden
  suggestions.hidden = !match
  suggestions.replaceChildren()
  if (!match) return
  try {
    if (load || !catalog.length) {
      const res = await fetch('/_sandbox/commands?' + query())
      if (!res.ok) throw Error()
      const data = await res.json()
      if (version !== commandRequest) return
      catalog = data
    }
    const items = catalog.filter((c) => c.name.toLowerCase().includes(match[1].toLowerCase()))
    for (const c of items) {
      const option = document.createElement('button')
      option.type = 'button'
      option.textContent = '/' + c.name + (c.description ? ' · ' + c.description : '')
      option.onclick = () => {
        input.value = '/' + c.name + ' '
        suggestions.hidden = true
        input.focus()
      }
      suggestions.append(option)
    }
    if (!items.length) suggestions.textContent = '当前没有匹配的指令'
  } catch {
    if (version === commandRequest) suggestions.textContent = '指令加载失败，请重新输入 /'
  }
}
input.oninput = () => {
  cursor = -1
  suggest()
  void showCommands()
}
try {
  if (sessionStorage.getItem('aurabot.sandbox.room') === 'private') activeKind = 'private'
} catch {}

function renderConversationList() {
  conversations.replaceChildren()
  const adminUser = usersList.find((u) => u.id === 'admin') ||
    usersList[0] || { id: 'admin', name: 'Admin' }
  const guests = usersList.filter((u) => u.id !== adminUser.id)
  memberCount.textContent = `共 ${usersList.length + 1} 个对话`

  const addItem = (
    itemKind: RoomKind,
    userId: string,
    title: string,
    subtitle: string,
    badge: string,
    avatarText: string,
    isGroup = false,
  ) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.role = 'option'
    const selected = itemKind === activeKind && (itemKind === 'group' || userId === activeUserId)
    btn.className = 'im-conv-item' + (selected ? ' is-active' : '')
    btn.setAttribute('aria-selected', String(selected))
    btn.dataset.kind = itemKind
    btn.dataset.userId = userId

    const avatar = document.createElement('span')
    avatar.className = 'im-conv-avatar' + (isGroup ? ' is-group' : '')
    avatar.textContent = avatarText

    const body = document.createElement('span')
    body.className = 'im-conv-body'
    const top = document.createElement('span')
    top.className = 'im-conv-top'
    const nameEl = document.createElement('b')
    nameEl.textContent = title
    const tagEl = document.createElement('small')
    tagEl.className = 'im-conv-badge'
    tagEl.textContent = badge
    top.append(nameEl, tagEl)
    const subEl = document.createElement('small')
    subEl.className = 'im-conv-sub'
    subEl.textContent = subtitle
    body.append(top, subEl)
    btn.append(avatar, body)
    btn.onclick = () => selectConversation(itemKind, userId)
    conversations.append(btn)
  }

  addItem(
    'private',
    adminUser.id,
    adminUser.name,
    '管理员私聊 · 主人视角',
    '私聊',
    adminUser.name.slice(0, 1).toUpperCase(),
  )

  addItem(
    'group',
    'sandbox-1',
    '沙盒群聊',
    `群成员 ${usersList.length + 1} 人（含机器人）`,
    '群聊',
    '群',
    true,
  )

  for (const guest of guests) {
    addItem(
      'private',
      guest.id,
      guest.name,
      `以 ${guest.name} 身份私聊`,
      '私聊',
      guest.name.slice(0, 1).toUpperCase(),
    )
  }
}

function renderGroupSpeakers() {
  const isGroup = activeKind === 'group'
  groupSpeakers.hidden = !isGroup
  groupSpeakers.replaceChildren()
  if (!isGroup) return
  const label = document.createElement('span')
  label.className = 'im-speakers-label'
  label.textContent = `群成员（${usersList.length}）· 当前发言：`
  groupSpeakers.append(label)
  for (const user of usersList) {
    const chip = document.createElement('button')
    chip.type = 'button'
    const active = user.id === groupSpeakerId
    chip.className = 'im-speaker-chip' + (active ? ' is-active' : '')
    chip.setAttribute('aria-pressed', String(active))
    chip.textContent = user.name
    chip.title = `在群聊中以 ${user.name}（${user.id}）身份发言`
    chip.onclick = () => {
      if (groupSpeakerId === user.id) return
      groupSpeakerId = user.id
      try {
        sessionStorage.setItem('aurabot.sandbox.groupSpeaker', groupSpeakerId)
      } catch {}
      renderGroupSpeakers()
      refreshHeader()
      for (const row of rows.values()) {
        const uid = row.dataset.userId || ''
        const dir = row.dataset.direction || ''
        row.className = 'row ' + (dir === 'in' && uid === currentActorId() ? 'me' : 'out')
      }
    }
    groupSpeakers.append(chip)
  }
}

function refreshHeader() {
  if (activeKind === 'group') {
    const speaker = usersList.find((u) => u.id === groupSpeakerId) || usersList[0]
    roomTitle.textContent = `沙盒群聊（${usersList.length + 1}人）`
    input.placeholder = `以 ${speaker?.name || 'Admin'} 身份在群聊中发言…`
  } else {
    const target = usersList.find((u) => u.id === activeUserId) || usersList[0]
    roomTitle.textContent = `${target?.name || 'Admin'} · 私聊`
    input.placeholder = `以 ${target?.name || 'Admin'} 身份发送私聊消息…`
  }
}

function selectConversation(nextKind: RoomKind, nextUserId: string, forceReconnect = false) {
  const changed = nextKind !== activeKind || (nextKind === 'private' && nextUserId !== activeUserId)
  if (!changed && !forceReconnect) return
  cancelRecording()
  activeKind = nextKind
  if (nextKind === 'private') activeUserId = nextUserId
  try {
    sessionStorage.setItem('aurabot.sandbox.room', activeKind)
    sessionStorage.setItem('aurabot.sandbox.actor', activeUserId)
  } catch {}
  input.value = ''
  files = []
  showFiles()
  cursor = -1
  setQuote()
  suggestions.hidden = true
  commandRequest++
  catalog = []
  suggest()
  renderConversationList()
  renderGroupSpeakers()
  refreshHeader()
  connect()
}
input.onkeydown = (e) => {
  if (e.isComposing) return
  if (!mention.hidden && ['Tab', 'Enter'].includes(e.key)) {
    e.preventDefault()
    mention.click()
    return
  }
  if (
    ['Tab', 'ArrowDown'].includes(e.key) &&
    !suggestions.hidden &&
    suggestions.firstElementChild
  ) {
    e.preventDefault()
    ;(suggestions.firstElementChild as HTMLElement).focus()
    return
  }
  if (e.key === 'Escape') {
    mention.hidden = true
    suggestions.hidden = true
    commandRequest++
    return
  }
  if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return
  const items = history()
  if (!items.length || (cursor < 0 && e.key === 'ArrowDown')) return
  e.preventDefault()
  if (cursor < 0) {
    draft = input.value
    cursor = items.length
  }
  cursor = Math.max(0, Math.min(items.length, cursor + (e.key === 'ArrowUp' ? -1 : 1)))
  input.value = cursor === items.length ? draft : items[cursor]
  suggest()
  void showCommands()
}
suggestions.onkeydown = (event) => {
  const options = Array.from(suggestions.querySelectorAll('button'))
  const index = options.indexOf(document.activeElement as HTMLButtonElement)
  if (event.key === 'Escape') {
    suggestions.hidden = true
    input.focus()
    return
  }
  if (!options.length || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
  event.preventDefault()
  if (event.key === 'ArrowUp' && index <= 0) input.focus()
  else options[Math.min(options.length - 1, index + (event.key === 'ArrowUp' ? -1 : 1))].focus()
}

let currentVoice: HTMLAudioElement | undefined
function voicePlayer(audio: HTMLAudioElement, fallback: HTMLAnchorElement) {
  const player = document.createElement('div')
  player.className = 'voice-player'
  const play = document.createElement('button')
  play.type = 'button'
  play.textContent = '▶'
  play.setAttribute('aria-label', '播放语音')
  const seek = document.createElement('input')
  seek.type = 'range'
  seek.min = '0'
  seek.max = '0'
  seek.step = '0.1'
  seek.value = '0'
  seek.setAttribute('aria-label', '语音播放进度')
  seek.disabled = true
  const elapsed = document.createElement('time')
  const clock = (s: number) =>
    Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0')
  const refresh = () => {
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0
    elapsed.textContent = clock(audio.currentTime) + ' / ' + clock(duration)
    seek.disabled = !duration
    seek.max = String(duration)
    seek.value = String(audio.currentTime)
    play.dataset.playing = String(!audio.paused)
    play.textContent = ''
    play.setAttribute('aria-label', audio.paused ? '播放语音' : '暂停语音')
  }
  audio.addEventListener('play', () => {
    if (currentVoice !== audio) currentVoice?.pause()
    currentVoice = audio
  })
  audio.controls = false
  audio.hidden = true
  for (const ev of ['loadedmetadata', 'durationchange', 'timeupdate', 'play', 'pause', 'ended'])
    audio.addEventListener(ev, refresh)
  play.onclick = () => {
    if (audio.paused)
      audio.play().catch(() => {
        status.textContent = '语音播放失败，请重试'
      })
    else audio.pause()
  }
  seek.oninput = () => {
    audio.currentTime = Number(seek.value)
  }
  audio.onerror = () => {
    fallback.textContent = '语音无法预览 · 打开附件'
    player.replaceWith(fallback)
  }
  player.append(play, seek, elapsed, audio)
  refresh()
  return player
}

function renderMessage(bubble: HTMLElement, message: SandboxMessage) {
  if (message.direction === 'in' && !message.rich) {
    bubble.textContent = message.content
    return
  }
  function render(node: NonNullable<SandboxMessage['elements']>[number]) {
    const tag = node.type,
      attrs = node.attrs
    if (['image', 'voice', 'video', 'file'].includes(tag)) {
      const src = String(attrs.url || '')
      const label = String(
        attrs.name ||
          attrs.title ||
          { image: '图片', voice: '语音', video: '视频', file: '附件' }[tag],
      )
      let url: URL
      try {
        url = new URL(src, location.href)
      } catch {
        bubble.append('[' + label + '不可用]')
        return
      }
      if (!src || !['http:', 'https:'].includes(url.protocol)) {
        bubble.append('[' + label + '不可用]')
        return
      }
      const link = document.createElement('a')
      link.href = url.href
      link.textContent = label
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      if (url.origin === location.origin) link.download = label
      let preview = tag
      if (tag === 'file') {
        const mime = String(attrs.mime || attrs['mime-type'] || '')
          .toLowerCase()
          .split(';')[0]
          .trim()
        const videoName = /\.(?:mp4|m4v|webm|ogv|mov)$/i
        const untyped = !mime || mime === 'application/octet-stream'
        if (
          mime.startsWith('video/') ||
          (untyped && (videoName.test(label) || videoName.test(url.pathname)))
        )
          preview = 'video'
        else {
          bubble.append(link)
          return
        }
      }
      const media =
        preview === 'image'
          ? document.createElement('img')
          : document.createElement(preview === 'video' ? 'video' : 'audio')
      if (media instanceof HTMLImageElement) {
        media.alt = label
        media.loading = 'lazy'
        media.referrerPolicy = 'no-referrer'
      } else {
        media.controls = true
        media.preload = 'metadata'
        media.setAttribute('aria-label', label)
      }
      if (media instanceof HTMLVideoElement) media.playsInline = true
      media.onerror = () => {
        link.textContent = label + '无法预览 · 打开附件'
        media.replaceWith(link)
      }
      media.src = url.href
      bubble.append(media instanceof HTMLAudioElement ? voicePlayer(media, link) : media)
    } else if (tag === 'sandbox:markdown' && message.direction === 'out') {
      const block = document.createElement('div')
      block.className = 'sandbox-markdown'
      block.innerHTML = markdown.render(markdownSource(node))
      for (const link of block.querySelectorAll('a')) {
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
      }
      for (const img of block.querySelectorAll('img')) {
        img.loading = 'lazy'
        img.referrerPolicy = 'no-referrer'
      }
      bubble.append(block)
    } else if (tag === 'at') {
      const at = document.createElement('span')
      at.className = 'at'
      at.textContent =
        '@' + (attrs.id === self.id ? self.name : String(attrs.name || attrs.id || ''))
      bubble.append(at)
    } else if (tag === 'br') bubble.append('\n')
    else if (tag === 'text') bubble.append(String(attrs.content || ''))
    else if (tag === 'quote') {
      const ref = document.createElement('blockquote')
      const author = document.createElement('strong')
      author.textContent = String(attrs.name || '引用消息')
      ref.append(author, String(attrs.preview || '原消息不可用'))
      bubble.append(ref)
    } else node.children?.forEach(render)
  }
  message.elements?.forEach(render)
  if (!bubble.hasChildNodes()) bubble.textContent = '此消息暂不支持预览'
}

function append(
  message: SandboxMessage,
  prepend = false,
  target: HTMLElement | DocumentFragment = log,
) {
  const row = document.createElement('div')
  row.dataset.id = message.id
  row.dataset.kind = message.kind
  row.dataset.userId = message.userId
  row.dataset.direction = message.direction
  row.hidden = row.dataset.kind !== activeKind
  row.className =
    'row ' + (message.direction === 'in' && message.userId === currentActorId() ? 'me' : 'out')
  const who = document.createElement('span')
  who.className = 'who'
  who.textContent = message.userName
  who.title = message.userId
  const bubble = document.createElement('div')
  bubble.className = 'bubble'
  renderMessage(bubble, message)
  const actions = document.createElement('button')
  actions.type = 'button'
  actions.className = 'quote-action'
  actions.textContent = '⋯'
  actions.setAttribute('aria-label', '消息操作')
  const open = (x: number, y: number) => {
    closeMenu()
    const menu = document.createElement('div')
    menu.className = 'message-menu'
    menu.setAttribute('role', 'menu')
    const copy = (value: string) => navigator.clipboard.writeText(value)
    const channelQuery = query()
    const items: Array<[string, () => unknown]> = [
      [
        '引用',
        () => {
          setQuote(
            message.id,
            message.userName + ' · ' + (bubble.textContent || '附件').slice(0, 100),
          )
          input.focus()
        },
      ],
      ['复制', () => copy((bubble.innerText || message.content).trim())],
      [
        '复制元素消息',
        () =>
          copy(
            JSON.stringify(
              message.elements?.length
                ? message.elements
                : [{ type: 'text', attrs: { content: message.content } }],
              null,
              2,
            ),
          ),
      ],
      [
        '删除',
        async () => {
          const response = await fetch('/_sandbox/delete?' + channelQuery, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: message.id }),
          })
          if (!response.ok) throw Error('删除失败')
        },
      ],
    ]
    for (const [label, action] of items) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = label
      button.setAttribute('role', 'menuitem')
      button.onclick = async () => {
        closeMenu()
        try {
          await action()
        } catch {
          status.textContent = label + '失败，请重试'
        }
      }
      menu.append(button)
    }
    document.body.append(menu)
    menu.style.left = Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4)) + 'px'
    menu.style.top = Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4)) + 'px'
    menu.querySelector('button')?.focus()
  }
  let hold: ReturnType<typeof setTimeout> | undefined
  let startX = 0,
    startY = 0
  const cancelHold = () => {
    clearTimeout(hold)
    hold = undefined
  }
  bubble.onpointerdown = (e) => {
    if (e.pointerType !== 'touch' || (e.target as HTMLElement).closest('button,input,a,video'))
      return
    cancelHold()
    startX = e.clientX
    startY = e.clientY
    hold = setTimeout(() => {
      if (row.isConnected) open(startX, startY)
    }, 550)
  }
  bubble.onpointermove = (e) => {
    if (Math.hypot(e.clientX - startX, e.clientY - startY) > 8) cancelHold()
  }
  bubble.onpointerup = bubble.onpointercancel = cancelHold
  row.oncontextmenu = (e) => {
    e.preventDefault()
    cancelHold()
    open(e.clientX, e.clientY)
  }
  actions.onclick = () => {
    const rect = actions.getBoundingClientRect()
    open(rect.left, rect.bottom)
  }
  const meta = document.createElement('div')
  meta.className = 'meta'
  meta.append(who, actions)
  row.append(meta, bubble)
  const previous = rows.get(message.id)
  if (previous) previous.replaceWith(row)
  else if (prepend) target.prepend(row)
  else target.append(row)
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
    const res = await fetch(
      '/_sandbox/history?before=' + encodeURIComponent(before) + '&' + query(),
    )
    if (!res.ok) throw Error()
    const page: Pick<SandboxSnapshot, 'messages' | 'hasEarlier'> = await res.json()
    if (version !== snapshotVersion) return
    const height = log.scrollHeight
    for (const message of page.messages.reverse()) if (!rows.has(message.id)) append(message, true)
    log.scrollTop += log.scrollHeight - height
    earlier.hidden = !page.hasEarlier
  } catch {
    status.textContent = '历史消息加载失败，可重新加载'
  } finally {
    earlier.disabled = false
  }
}

let stream: EventSource
function connect() {
  closeMenu()
  currentVoice?.pause()
  stream?.close()
  snapshotVersion++
  earlier.hidden = true
  log.replaceChildren()
  rows.clear()
  status.textContent = '正在连接'
  delete status.dataset.connected
  stream = new EventSource('/_sandbox/stream?' + query())
  stream.addEventListener('snapshot', (event) => {
    const state: SandboxSnapshot = JSON.parse(event.data)
    snapshotVersion++
    earlier.hidden = !state.hasEarlier
    log.replaceChildren()
    rows.clear()
    self = state.self

    const batch = document.createDocumentFragment()
    for (const message of state.messages) append(message, false, batch)
    log.append(batch)
    log.scrollTop = log.scrollHeight
  })
  stream.onopen = () => {
    status.dataset.connected = 'true'
    status.textContent = '已连接'
  }
  stream.onerror = () => {
    delete status.dataset.connected
    status.textContent = '连接中断，正在重连'
  }
  stream.onmessage = (event) => {
    append(JSON.parse(event.data))
    log.scrollTop = log.scrollHeight
  }
  stream.addEventListener('change', (event) => {
    const change: { message: SandboxMessage; deleted: boolean } = JSON.parse(event.data)
    if (!change.deleted) return append(change.message)
    rows.get(change.message.id)?.remove()
    rows.delete(change.message.id)
  })
}
async function loadUsers(selected: string | null, openNewPrivate = false) {
  const res = await fetch('/_sandbox/users')
  if (!res.ok) throw Error()
  const users: SandboxUser[] = await res.json()
  usersList = users.length ? users : [{ id: 'admin', name: 'Admin' }]
  if (selected && usersList.some((u) => u.id === selected)) {
    if (openNewPrivate) {
      activeKind = 'private'
      activeUserId = selected
    } else if (activeKind === 'private') {
      activeUserId = selected
    }
  }
  if (!usersList.some((u) => u.id === activeUserId)) activeUserId = usersList[0].id
  if (!usersList.some((u) => u.id === groupSpeakerId)) groupSpeakerId = usersList[0].id
  addUser.disabled = usersList.length >= 11
  selectConversation(activeKind, activeUserId, true)
}
addUser.onclick = async () => {
  addUser.disabled = true
  try {
    const res = await fetch('/_sandbox/users', { method: 'POST' })
    if (!res.ok && res.status !== 409) throw Error()
    const created = res.ok ? await res.json() : null
    await loadUsers(created ? created.id : activeUserId, Boolean(created))
    if (created) status.textContent = `已添加成员 ${created.name}（已加入群聊并创建私聊）`
  } catch {
    status.textContent = '添加失败，请重试'
    addUser.disabled = false
  }
}
let savedActor: string | null = null
try {
  savedActor = sessionStorage.getItem('aurabot.sandbox.actor')
  const savedSpeaker = sessionStorage.getItem('aurabot.sandbox.groupSpeaker')
  if (savedSpeaker) groupSpeakerId = savedSpeaker
} catch {}
loadUsers(savedActor).catch(() => {
  status.textContent = '用户列表加载失败'
  connect()
})

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  const text = input.value.trim()
  if ((!text && !files.length) || button.disabled) return
  const sending = [...files]
  const room = activeKind,
    userId = currentActorId(),
    quoted = quoteId,
    key = historyKey()
  button.disabled = true
  try {
    const uploads = await Promise.all(
      sending.map(
        (file) =>
          new Promise<{ name: string; data: string }>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve({ name: file.name, data: String(reader.result) })
            reader.onerror = reject
            reader.readAsDataURL(file)
          }),
      ),
    )
    const response = await fetch('/_sandbox/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        files: uploads,
        kind: room,
        userId,
        quoteId: quoted || undefined,
      }),
    })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    if (historyKey() !== key) return
    if (quoteId === quoted) setQuote()
    suggestions.hidden = true
    commandRequest++
    if (text) {
      try {
        const items = history()
        if (items.at(-1) !== text)
          localStorage.setItem(historyKey(), JSON.stringify([...items, text].slice(-80)))
      } catch {}
    }
    files = files.filter((f) => !sending.includes(f))
    showFiles()
    cursor = -1
    mention.hidden = true
    if (input.value.trim() === text) input.value = ''
    status.textContent = '已发送'
  } catch {
    status.textContent = '发送失败，请重试'
  } finally {
    button.disabled = false
    input.focus()
  }
})
