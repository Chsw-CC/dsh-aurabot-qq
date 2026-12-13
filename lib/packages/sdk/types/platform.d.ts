import * as minato from 'minato';
import Schemastery from '@deepseek-ai/schemastery';

type AudioInput = ArrayBufferView | ArrayBuffer

interface SilkAudioResult {
  data: Uint8Array

  duration: number
}

interface SilkService {
  encode(input: AudioInput, sampleRate: number): Promise<SilkAudioResult>
  decode(input: AudioInput, sampleRate: number): Promise<SilkAudioResult>
  getDuration(data: AudioInput, frameMs?: number): number
  isSilk(data: AudioInput): boolean
  isWav(data: AudioInput): boolean
  getWavFileInfo(data: AudioInput): {
    chunkInfo: { chunkId: string; dataOffset: number; dataLength: number }[]
    fmt: {
      formatCode: number
      numberOfChannels: number
      sampleRate: number
      bytesPerSec: number
      bytesPerFrame: number
      bitsPerSample: number
    }
  }

  transfer(absolutePath: string): Promise<string>
}

interface TableData {
  name: string
  fields: Record<string, any>
  config: {
    primary: string | string[]
    autoInc?: boolean
    unique?: any[]
    indexes?: any[]
    foreign?: Record<string, any>
  }
  sequence: number
  rows: Record<string, any>[]
}
interface IdentityKey {
  platform: string
  botId: string
  kind: 'user' | 'private' | 'group' | 'channel'
  id: string
}
interface IdentityAccess {
  list(
    table: 'users' | 'channels',
    platform: string,
    botId: string,
    query: string,
    limit: number,
    offset: number,
  ): {
    rows: (IdentityKey & {
      name: string
      nickname?: string
      effective: number
      seen: number
      channelId?: string[]
    })[]
    more: boolean
  }
  validateLevel(key: IdentityKey, value: number): void

  publish(changes: { key: IdentityKey; patch: Record<string, any> | null }[]): void
}

interface NativeBackend {
  kind: 'minato'
  open(context: { directory: IdentityAccess }): Promise<{
    service: minato.Database
    freeze(): Promise<() => void>
    exportTables(): Promise<TableData[]>
    close(): Promise<void>
  }>
  replace(tables: TableData[]): Promise<void>
  load(): Promise<TableData[]>
}
interface RecordBackend {
  kind: 'records'
  load(): TableData[]
  commit(tables: TableData[], deleted: string[]): void
  replace(tables: TableData[]): void
  legacyJournal?: string
  initialized(): boolean
}

interface RequestOptions extends RequestInit {
  baseURL?: string
  params?: Record<string, unknown>
  data?: unknown
  timeout?: number
  responseType?: 'json' | 'text' | 'arraybuffer' | 'blob' | 'stream' | 'formdata'
  validateStatus?: (status: number) => boolean
}
interface HttpResult<T> {
  data: T
  url: string
  status: number
  statusText: string
  headers: Headers
}
interface PluginHttp {
  <T = unknown>(url: string | URL, config?: RequestOptions): Promise<HttpResult<T>>
  <T = unknown>(method: string, url: string | URL, config?: RequestOptions): Promise<HttpResult<T>>
  get<T = unknown>(url: string | URL, config?: RequestOptions): Promise<T>
  delete<T = unknown>(url: string | URL, config?: RequestOptions): Promise<T>
  head(url: string | URL, config?: RequestOptions): Promise<Headers>
  post<T = unknown>(url: string | URL, data?: unknown, config?: RequestOptions): Promise<T>
  put<T = unknown>(url: string | URL, data?: unknown, config?: RequestOptions): Promise<T>
  patch<T = unknown>(url: string | URL, data?: unknown, config?: RequestOptions): Promise<T>
  extend(config: RequestOptions): PluginHttp
}

type SchemaNode = Schemastery<any, unknown, any>
type DynamicSchemaProvider =
  | SchemaNode
  | ((draft: Record<string, unknown>) => SchemaNode | Promise<SchemaNode>)

interface RuntimeCommandConfig {
  authority?: number
  permissions?: string[]
}
interface RuntimeMatchOptions {
  appel?: boolean
  fuzzy?: boolean
}
interface RuntimeShortcut extends RuntimeMatchOptions {
  args?: unknown[]
  options?: Record<string, unknown>
}
interface RuntimeOption extends RuntimeCommandConfig {
  type?: string
  fallback?: unknown
  value?: unknown
}
type RuntimeLogger = Pick<Console, 'info' | 'warn' | 'error' | 'debug'>
interface PluginFiber {
  readonly uid: number | null
  readonly state: number
  dispose(): Promise<void>
}
interface RuntimeServices {
  timer: {
    setTimeout(fn: () => void, delay: number): () => void
    setInterval(fn: () => void, delay: number): () => void
  }
  scope: PluginFiber
  lifecycle: { flush(): Promise<void> }
  registry: {
    readonly size: number
    has(plugin: Function | object): boolean
    delete(plugin: Function | object): unknown
  }
  reflect: {
    get(name: string, strict?: boolean): unknown
    provide(name: string, value?: unknown): () => void
  }
  permissions: { test(names: string[], session: unknown): Promise<boolean> }
  schema: typeof Schemastery & {
    set(name: string, provider: DynamicSchemaProvider): void
  }
}

interface Login {
  sn?: number
  adapter?: string
  features?: string[]
  platform: string
  user: User
  status: 0 | 1 | 2 | 3 | 4
}

interface Page<T> {
  data: T[]
  next?: string
}
interface GuildRole {
  id: string
  name?: string
}
type NativeOptions = { timeoutMs?: number }
type NativeMethod = <T = any>(
  params?: Record<string, unknown>,
  options?: NativeOptions,
) => Promise<T>
interface NativeApi {
  <T = any>(action: string, params?: Record<string, unknown>, options?: NativeOptions): Promise<T>
  [action: string]: NativeMethod
}

interface ProtocolMethods {
  supportsEvent(event: string): boolean | undefined
  supportsApi(method: string): boolean
  getLogin(): Promise<Login>
  editMessage(channelId: string, messageId: string, content: unknown): Promise<void>
  handleFriendRequest(messageId: string, approve: boolean, comment?: string): Promise<void>
  handleGuildMemberRequest(messageId: string, approve: boolean, comment?: string): Promise<void>
  handleGuildRequest(messageId: string, approve: boolean, comment?: string): Promise<void>
  getGuildMember(guildId: string, userId: string): Promise<GuildMember>
  getGuildMemberList(guildId: string, next?: string): Promise<Page<GuildMember>>
  kickGuildMember(guildId: string, userId: string, permanent?: boolean): Promise<void>
  muteGuildMember(guildId: string, userId: string, duration: number, reason?: string): Promise<void>
  createDirectChannel(userId: string): Promise<Channel>
  createChannel(guildId: string, data: Partial<Channel>): Promise<Channel>
  updateChannel(channelId: string, data: Partial<Channel>): Promise<void>
  deleteChannel(channelId: string): Promise<void>
  getGuildRoleList(guildId: string, next?: string): Promise<Page<GuildRole>>
  createGuildRole(guildId: string, data: Partial<GuildRole>): Promise<GuildRole>
  updateGuildRole(guildId: string, roleId: string, data: Partial<GuildRole>): Promise<void>
  deleteGuildRole(guildId: string, roleId: string): Promise<void>
  setGuildMemberRole(guildId: string, userId: string, roleId: string): Promise<void>
  unsetGuildMemberRole(guildId: string, userId: string, roleId: string): Promise<void>
  clearReaction(channelId: string, messageId: string, emoji?: string): Promise<void>
  getReactionList(
    channelId: string,
    messageId: string,
    emoji: string,
    next?: string,
  ): Promise<Page<User>>
  getFriendPage(next?: string): Promise<Page<User>>
  getGuildPage(next?: string): Promise<Page<Guild>>
  getChannelPage(guildId: string, next?: string): Promise<Page<Channel>>
  getFriendIter(): AsyncIterable<User>
  getGuildIter(): AsyncIterable<Guild>
  getChannelIter(guildId: string): AsyncIterable<Channel>
  getGuildMemberIter(guildId: string): AsyncIterable<GuildMember>
  getGuildRoleIter(guildId: string): AsyncIterable<GuildRole>
  getReactionIter(channelId: string, messageId: string, emoji: string): AsyncIterable<User>
  getMessageIter(channelId: string): AsyncIterable<Message>
  broadcast(channels: readonly string[], content: unknown, delay?: number): Promise<string[]>
}

type ConnectedBot = BotLike &
  ProtocolMethods & {
    internal: NativeApi
    readonly sid: `${string}:${string}`
    readonly userId: string
    readonly user: Readonly<User>
    readonly name?: string
    readonly nick?: string
    readonly avatar?: string
    readonly isActive: boolean
  }
type RequiredAdapterFields =
  | 'id'
  | 'platform'
  | 'selfId'
  | 'status'
  | 'supports'
  | 'sendMessage'
  | 'sendPrivateMessage'
type AdapterBot = Pick<BotLike, RequiredAdapterFields> &
  Partial<Omit<BotLike, RequiredAdapterFields | 'internal'> & ProtocolMethods> &
  Partial<Pick<ConnectedBot, 'user' | 'name' | 'nick' | 'avatar'>> & {
    internal?: BotLike['internal'] | Record<string, NativeMethod>
  }

type TargetType = 'group' | 'private' | 'channel'

interface Target {
  platform: string

  botId: string
  type: TargetType

  id: string
}

type BotStatus = 'registered' | 'connecting' | 'online' | 'offline' | 'error'

type Capability =
  | 'text'
  | 'at'
  | 'sharp'
  | 'emoji'
  | 'button'
  | 'a'
  | 'br'
  | 'p'
  | 'b'
  | 'i'
  | 'u'
  | 's'
  | 'spl'
  | 'code'
  | 'sup'
  | 'sub'
  | 'face'
  | 'image'
  | 'voice'
  | 'video'
  | 'file'
  | 'forward'
  | 'markdown'
  | 'html'
  | 'satori'
  | 'quote'
  | `${string}:${string}`
  | 'reaction'

interface SendOptions {
  sourceUserId?: string

  signal?: AbortSignal
  proactive?: boolean
  proactiveCause?: string
  replyTo?: string
  timeoutMs?: number
}

interface User {
  id: string
  name?: string
  nick?: string
  avatar?: string
  isBot?: boolean
  raw?: unknown
}

interface Guild {
  id: string
  name?: string
  avatar?: string
  raw?: unknown
}

type ChannelType = 'text' | 'voice' | 'category' | 'direct'

interface Channel {
  id: string
  type: ChannelType
  name?: string
  guildId?: string
  parentId?: string
  raw?: unknown
}

interface GuildMember {
  user: User
  nick?: string
  roles?: string[]
  joinedAt?: number
  raw?: unknown
}

interface Message {
  userName?: string
  channelType?: 'private' | 'group' | 'channel'
  id: string
  channelId: string
  userId: string
  content: string
  elements?: Element[]
  createdAt?: number
  raw?: unknown
}

interface MessagePage {
  data: Message[]
  prev?: string
  next?: string
}

interface MessageQuery {
  direction?: 'before' | 'after' | 'around'

  address?: 'channel' | 'user'
  channelType?: Message['channelType']
  limit?: number

  next?: string
  order?: 'asc' | 'desc'
}

interface FileRef {
  name: string
  id?: string
  url?: string
  extra?: Record<string, unknown>
}

interface ReplyElementSpec {
  readonly description: string
  readonly example: string
  readonly attributes?: Readonly<Record<string, string>>
  readonly body?: string
}

type ReplyElements = Readonly<Record<string, ReplyElementSpec>>

interface BotLike {
  readonly replyElements?: ReplyElements

  readonly replyConstraints?: string
  readonly reactionFormat?: 'qq-face' | 'emoji'

  readonly protocol?: string

  readonly nativeActions?: readonly string[]
  readonly id: string
  readonly platform: string
  readonly selfId: string
  readonly status: BotStatus

  supports(capability: Capability, type?: TargetType): boolean

  sendMessage(channelId: string, content: unknown, options?: SendOptions): Promise<unknown>
  sendPrivateMessage(userId: string, content: unknown, options?: SendOptions): Promise<unknown>

  getSelfId(): string
  getSelf(): Promise<User>
  getUser(userId: string): Promise<User>
  getFriendList(): Promise<User[]>

  getGuild(guildId: string): Promise<Guild>
  getGuildList(): Promise<Guild[]>
  getUserList(guildId: string): Promise<GuildMember[]>

  getChannel(channelId: string, type?: Message['channelType']): Promise<Channel>
  getChannelList(guildId: string): Promise<Channel[]>

  getMessage(channelId: string, messageId: string): Promise<Message>
  getMessagePage(channelId: string, query?: MessageQuery): Promise<MessagePage>
  getMessageList(channelId: string, query?: MessageQuery): Promise<Message[]>
  deleteMessage(channelId: string, messageId: string | readonly string[]): Promise<void>
  updateMessage(channelId: string, messageId: string, content: unknown): Promise<Message>

  _request?<T = any>(
    action: string,
    params?: Record<string, unknown>,
    options?: { timeoutMs?: number },
  ): Promise<T>
  internal<T = any>(
    action: string,
    params?: Record<string, unknown>,
    options?: { timeoutMs?: number },
  ): Promise<T>

  createReaction(
    channelId: string,
    messageId: string,
    emoji: string,
    channelType?: 'private' | 'group',
  ): Promise<void>
  deleteReaction(channelId: string, messageId: string, emoji: string): Promise<void>

  sendTyping(channelId: string, type?: Message['channelType']): Promise<void>

  getFileUrl(channelId: string, file: FileRef, type?: Message['channelType']): Promise<string>
}

interface Element {
  type: string

  attrs: Record<string, any>
  children?: Element[]
}

type ElementSource = string | Element | Element[] | null | undefined

type Selector = string | ((element: Element) => boolean)

interface ElementFactory {
  (type: string, attrs?: Record<string, any>, children?: Element[]): Element
  text(content: string): Element
  at(id: string | number, name?: string): Element
  image(url: string, extra?: Record<string, any>): Element
  voice(url: string, extra?: Record<string, any>): Element
  video(url: string, extra?: Record<string, any>): Element
  file(url: string, name?: string): Element
  face(id: string | number): Element
  quote(id: string | number): Element
  forward(idOrChildren: string | number | Element[]): Element
  parse(source: string): Element[]
  stringify(source: ElementSource): string
  select(source: ElementSource, selector: Selector): Element[]
  normalize(source: ElementSource): Element[]

  degrade(
    source: ElementSource,
    supports: (capability: Capability) => boolean,
  ): Element[]
  isElement(value: unknown): value is Element
}

interface MessageQuote {
  id: string
  channelId: string
  userId?: string
  content?: string
  createdAt?: number
  deletedAt?: number
}

interface MessageEvent {
  id: string
  sn?: number
  type: 'message-created'
  timestamp: number
  login: Login
  user: User
  channel: { id: string; type: 0 | 1; name?: string }
  guild?: { id: string; name?: string }
  message: { id?: string; content: string; elements: Element[]; quote?: MessageQuote }
}

export type { AdapterBot, BotStatus, Capability, Channel, ChannelType, ConnectedBot, Element, ElementFactory, ElementSource, FileRef, Guild, GuildMember, GuildRole, HttpResult, Login, Message, MessageEvent, MessagePage, MessageQuery, MessageQuote, NativeApi, NativeBackend, Page, PluginFiber, PluginHttp, ProtocolMethods, RecordBackend, ReplyElementSpec, ReplyElements, RequestOptions, RuntimeCommandConfig, RuntimeLogger, RuntimeMatchOptions, RuntimeOption, RuntimeServices, RuntimeShortcut, Selector, SendOptions, SilkAudioResult, SilkService, TableData, Target, User };
