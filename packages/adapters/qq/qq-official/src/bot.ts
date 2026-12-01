/**
 * QQ 官方机器人（QQ 开放平台的群机器人 / 单聊机器人）。
 *
 * 和频道机器人不是一回事：会话 id 是 `group_openid` / `user_openid`（不是 QQ 号），
 * 被动回复必须带 `msg_id` + 递增的 `msg_seq`，否则会被平台拒掉。
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import type { InboundMessage } from '../../../../../src/types/adapter/adapter.ts'
import type { BotStatus, Capability, SendOptions } from '../../../../../src/types/adapter/bot.ts'
import type { QQOpenApi } from './common/openapi.ts'
import { Bot, BotStateError } from '../../../../../src/core/bot/index.ts'
import { renderQQText } from './common/render.ts'
import { normalize, select, type Element, type ElementSource } from '../../../../../src/core/message/element/element.ts'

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
  selfId?: string
  id?: string
  log?: { warn: (...args: any[]) => void }
}

/** 官方机器人能稳定表达的：文本、markdown、引用回复。图片要先走富媒体上传。 */
const CAPABILITIES: Capability[] = ['text', 'markdown', 'quote']

export class QQOfficialBot extends Bot {
  readonly platform = 'qq'
  private readonly api: QQOpenApi
  private readonly voiceData?: QQOfficialBotInit['voiceData']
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
    this.voiceData = init.voiceData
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

  override async getSelf() {
    const id = this.self
    if (id && !this.profile.name && this.state === 'online') {
      try {
        const me = await this.api.request<{ id: string; username?: string; avatar?: string }>('GET', '/users/@me')
        if (this.self === id && me.id === id) this.profile = { name: me.username?.trim(), avatar: me.avatar || this.profile.avatar }
      } catch { /* 部分机器人没有资料读取权限，控制台将显示 AppID。 */ }
    }
    return { id: this.self, ...this.profile }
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
    if (capability === 'voice') return Boolean(this.voiceData)
    return CAPABILITIES.includes(capability)
  }

  dispatch(message: InboundMessage, deliver: () => void): void {
    this.incoming.run(message, deliver)
  }

  /** 群聊：`group_openid` 来自入站事件的 `group_openid`。 */
  async sendMessage(groupOpenId: string, content: unknown, options?: SendOptions): Promise<unknown> {
    this.assertOnline('sendMessage')
    return this.deliver('group', groupOpenId, content, options)
  }

  /** 单聊：`user_openid` 来自入站事件的 `author.user_openid`。 */
  async sendPrivateMessage(userOpenId: string, content: unknown, options?: SendOptions): Promise<unknown> {
    this.assertOnline('sendPrivateMessage')
    return this.deliver('private', userOpenId, content, options)
  }

  private async deliver(type: 'group' | 'private', id: string, content: unknown, options?: SendOptions) {
    const path = '/v2/' + (type === 'group' ? 'groups' : 'users') + '/' + encodeURIComponent(id)
    const send = (body: QQOfficialMessageParams) => {
      this.assertOnline('sendMessage')
      return this.api.request('POST', path + '/messages', { ...body, ...this.replyFields(type, id, options) })
    }
    const render = (part: unknown) => renderQQText(part, { supports: cap => this.supports(cap) })
    if (!this.voiceData || !select(content as ElementSource, 'voice').length)
      return send({ msg_type: 0, content: render(content) })
    const receipts: unknown[] = []
    let text = ''
    const flush = async () => {
      if (text.trim()) receipts.push(await send({ msg_type: 0, content: text }))
      text = ''
    }
    const walk = async (elements: Element[]) => {
      for (const el of elements) {
        if (el.type === 'voice') {
          const source = String(el.attrs.url || el.attrs.file || el.attrs.src || '')
          if (!source) throw Error('QQ 语音元素缺少音频文件')
          const data = await this.voiceData(source)
          await flush()
          const upload = await this.api.request<{file_info?: string}>('POST', path + '/files', {
            file_type: 3, file_data: data, srv_send_msg: false,
          })
          if (!upload.file_info) throw Error('QQ 语音上传未返回 file_info')
          receipts.push(await send({ msg_type: 7, media: { file_info: upload.file_info } }))
        } else if (el.children && select(el.children, 'voice').length) await walk(el.children)
        else text += render(el)
      }
    }
    await walk(normalize(content as ElementSource))
    await flush()
    return receipts.length === 1 ? receipts[0] : receipts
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
