/**
 * QQ 官方机器人（QQ 开放平台的群机器人 / 单聊机器人）。
 *
 * 和频道机器人不是一回事：会话 id 是 `group_openid` / `user_openid`（不是 QQ 号），
 * 被动回复必须带 `msg_id` + 递增的 `msg_seq`，否则会被平台拒掉。
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import type { InboundMessage } from '../../../../../src/types/adapter/adapter.ts'
import type { BotStatus, Capability, ReplyElements, SendOptions } from '../../../../../src/types/adapter/bot.ts'
import type { QQOpenApi } from './common/openapi.ts'
import { Bot, BotStateError } from '../../../../../src/core/bot/index.ts'
import { MessageEncoder } from '../../../../../src/core/message/element/encoder.ts'
import { readImageSource } from '../../../messaging.ts'
import { mimeOf } from '../../../../../src/core/message/media/inspect.ts'
import { renderQQText } from './common/render.ts'
import { select, type Element, type ElementSource } from '../../../../../src/core/message/element/element.ts'

/** QQ 官方机器人 `POST /v2/groups/{group_openid}/messages` 的入参。 */
export interface QQOfficialMessageParams {
  /** 文本内容；markdown 时放 markdown 源。 */
  content?: string
  /** 0 文本 / 2 markdown / 3 ark / 7 富媒体。 */
  msg_type: 0 | 2 | 3 | 7
  /** 被动回复必填：收到的那条消息 id。 */
  msg_id?: string
  /** 同一条 msg_id 的第几条回复，从 1 递增；重复会报错。 */
  msg_seq?: number
  markdown?: { custom_template_id?: string; content?: string }
  keyboard?: Record<string, unknown>
  media?: { file_uuid?: string; file_info?: string; ttl?: number }
}

export interface QQOfficialBotInit {
  api: QQOpenApi
  voiceData?: (source: string) => Promise<string>
  markdownEnabled?: boolean
  voiceAvailable?: () => boolean
  selfId?: string
  id?: string
  log?: { warn: (...args: any[]) => void }
}

const markdownElement = {
  'qq:markdown': {
    description: '用 QQ 原生 Markdown 发送排版消息。',
    body: 'Markdown 正文。',
    example: '<message><qq:markdown>**当前进度**</qq:markdown></message>',
  },
} as const satisfies ReplyElements

function mediaType(type: string, voiceEnabled: boolean) {
  if (type === 'image' || type === 'img') return 'image'
  if (type === 'voice' && voiceEnabled) return 'voice'
}

export class QQOfficialBot extends Bot {
  readonly platform = 'qq'
  declare readonly replyElements?: ReplyElements
  private readonly api: QQOpenApi
  private readonly voiceData?: QQOfficialBotInit['voiceData']
  private readonly voiceAvailable?: () => boolean
  private readonly key: string
  private readonly log?: { warn: (...args: any[]) => void }
  private readonly incoming = new AsyncLocalStorage<Pick<InboundMessage, 'type' | 'channelId' | 'messageId'>>()
  private readonly sequences = new Map<string, number>()
  private profile: { name?: string; avatar?: string } = {}
  private self = ''
  private state: BotStatus = 'registered'
  private reason = ''

  constructor(init: QQOfficialBotInit) {
    super()
    this.api = init.api
    if (init.markdownEnabled) this.replyElements = markdownElement
    this.voiceData = init.voiceData
    this.voiceAvailable = init.voiceAvailable
    this.self = init.selfId ?? ''
    this.key = init.id ?? 'qq-official-bot'
    this.log = init.log
  }

  get id(): string {
    return this.self || this.key
  }

  get selfId(): string {
    return this.self
  }

  get status(): BotStatus {
    return this.state
  }

  get lastErrorMessage(): string {
    return this.reason
  }

  setSelfId(selfId: string, user?: { username?: string; avatar?: string }): void {
    this.self = String(selfId)
    this.profile = { name: user?.username?.trim(), avatar: user?.avatar }
  }

  get user() { return { id: this.selfId, ...this.profile } }

  override async getSelf() {
    const id = this.self
    if (id && !this.profile.name && this.state === 'online') {
      try {
        const me = await this.api.request<{ id: string; username?: string; avatar?: string }>('GET', '/users/@me')
        if (this.self === id && me.id === id) this.profile = { name: me.username?.trim(), avatar: me.avatar || this.profile.avatar }
      } catch { /* 部分机器人没有资料读取权限，控制台将显示 AppID。 */ }
    }
    return this.user
  }

  markOnline(): void {
    this.state = 'online'
    this.reason = ''
  }

  markOffline(reason: string): void {
    this.state = 'offline'
    this.reason = reason
  }

  markError(error: Error): void {
    this.state = 'error'
    this.reason = error.message
  }

  supports(capability: Capability): boolean {
    return capability === 'text' || capability === 'br' || Boolean(mediaType(capability, this.canSendVoice)) ||
      Boolean(this.replyElements && Object.hasOwn(this.replyElements, capability))
  }

  private get canSendVoice() {
    return Boolean(this.voiceData) && (this.voiceAvailable?.() ?? true)
  }

  dispatch(message: InboundMessage, deliver: () => void): void {
    this.incoming.run(message, deliver)
  }

  protected createMessageEncoder(id: string, options?: SendOptions, direct = false) {
    this.assertOnline('sendMessage')
    const type = direct ? 'private' : 'group'
    const path = '/v2/' + (direct ? 'users' : 'groups') + '/' + encodeURIComponent(id)
    const send = (body: QQOfficialMessageParams) => {
      options?.signal?.throwIfAborted()
      this.assertOnline('sendMessage')
      return this.api.request('POST', path + '/messages', { ...body, ...this.replyFields(type, id, options) })
    }
    const upload = async (type: 'image' | 'voice', source: string) => {
      let data: string
      if (type === 'image') {
        const bytes = await readImageSource(source, { signal: options?.signal })
        if (!mimeOf(bytes).startsWith('image/')) throw Error('QQ 图片内容无效')
        data = bytes.toString('base64')
      } else {
        data = await this.voiceData!(source)
      }
      options?.signal?.throwIfAborted()
      const result = await this.api.request<{ file_info?: string }>('POST', path + '/files', {
        file_type: type === 'image' ? 1 : 3, file_data: data, srv_send_msg: false,
      })
      if (!result.file_info) throw Error('QQ 富媒体上传未返回 file_info')
      return result.file_info
    }
    return new QQOfficialMessageEncoder(send, element => renderQQText(element, { supports: cap => this.supports(cap) }),
      upload, this.canSendVoice, this.supports('qq:markdown'), this.log)
  }

  async sendPrivateMessage(userId: string, content: unknown, options?: SendOptions) {
    return this.createMessageEncoder(userId, options, true).send(content as ElementSource)
  }

  private replyFields(type: 'group' | 'private', id: string, options?: SendOptions) {
    const body: Pick<QQOfficialMessageParams, 'msg_id' | 'msg_seq'> = {}
    const incoming = this.incoming.getStore()
    const replyTo = options?.replyTo || (incoming?.type === type && incoming.channelId === id ? incoming.messageId : undefined)
    if (replyTo) {
      body.msg_id = replyTo
      body.msg_seq = (this.sequences.get(replyTo) ?? 0) + 1
      this.sequences.delete(replyTo)
      this.sequences.set(replyTo, body.msg_seq)
      if (this.sequences.size > 8192) this.sequences.delete(this.sequences.keys().next().value)
    }
    return body
  }

  private assertOnline(action: string): void {
    if (this.state !== 'online') {
      this.log?.warn(`官方机器人 ${this.id} 不在线，不能 ${action}`)
      throw new BotStateError(this, action)
    }
  }
}

class QQOfficialMessageEncoder extends MessageEncoder {
  private text = ''
  private receipts: unknown[] = []
  private attachmentError?: Error
  private readonly log?: QQOfficialBotInit['log']
  private readonly submit: (body: QQOfficialMessageParams) => Promise<unknown>
  private readonly renderText: (element: Element) => string
  private readonly upload: (type: 'image' | 'voice', source: string) => Promise<string>
  private readonly voiceEnabled: boolean
  private readonly markdownEnabled: boolean

  constructor(submit: (body: QQOfficialMessageParams) => Promise<unknown>, renderText: (element: Element) => string,
    upload: (type: 'image' | 'voice', source: string) => Promise<string>, voiceEnabled: boolean, markdownEnabled: boolean, log?: QQOfficialBotInit['log']) {
    super()
    this.submit = submit
    this.renderText = renderText
    this.upload = upload
    this.voiceEnabled = voiceEnabled
    this.markdownEnabled = markdownEnabled
    this.log = log
  }


  protected async visit(element: Element) {
    if (element.type === 'qq:markdown' && this.markdownEnabled) {
      await this.flushText()
      const content = this.renderText(element)
      if (content.trim()) this.receipts.push(await this.submit({ msg_type: 2, markdown: { content } }))
      return
    }
    const type = mediaType(element.type, this.voiceEnabled)
    if (type) {
      const source = String(element.attrs.url || element.attrs.file || element.attrs.src || '')
      await this.flushText()
      let file_info: string
      try {
        if (!source) throw Error('QQ 富媒体元素缺少文件地址')
        file_info = await this.upload(type, source)
      } catch (error) {
        if (type === 'image') throw error
        this.attachmentError = error
        this.log?.warn('官方 QQ 语音上传失败：' + error.message)
        return
      }
      this.receipts.push(await this.submit({ msg_type: 7, media: { file_info } }))
    } else if (element.children && select(element.children, child => mediaType(child.type, this.voiceEnabled) != null || (this.markdownEnabled && child.type === 'qq:markdown')).length) {
      await this.render(element.children)
    } else this.text += this.renderText(element)
  }

  private async flushText() {
    if (this.text.trim()) this.receipts.push(await this.submit({ msg_type: 0, content: this.text }))
    this.text = ''
  }

  protected async flush() {
    await this.flushText()
    if (!this.receipts.length && this.attachmentError) throw this.attachmentError
    if (!this.receipts.length) return { ok: false, skipped: true }
    return this.receipts.length === 1 ? this.receipts[0] : this.receipts
  }
}
