/**
 * 适配器契约：一个适配器就是「注册 bot → 连接 → 上线 → 可用 → 断开 → 下线」。
 *
 * 适配器不是宿主的内置特例，而是普通插件里调 `ctx.adapter(spec, config)`。
 * 宿主负责把它挂进 `ctx.bots`、发上线/下线事件、模块卸载时断开。
 */

import type { Capability } from './bot.ts'
import type { AdapterBot } from './protocol.ts'
import type { Element } from '../core/element.ts'
import type { TargetType } from '../core/target.ts'

/**
 * 适配器收到一条平台消息后投给宿主的东西。
 *
 * 适配器只负责「翻译成这层」，不碰指令、中间件、模型——那些是宿主管线的事。
 * `content` 不写时由 `elements` 推纯文本；`elements` 不写时把 `content` 当一条 text。
 */
export interface InboundMessage {
  type: TargetType
  /** 群号 / 私聊用户号 / 频道号。 */
  channelId: string
  /** 发消息的人。 */
  userId: string
  userName?: string
  guildName?: string
  eventId?: string
  author?: import('./bot.ts').User
  channelName?: string
  content?: string
  elements?: Element[]
  messageId?: string
  sn?: number
  guildId?: string
  timestamp?: number
  /** 平台原始事件：核心不解析，原样转给模块。 */
  raw?: unknown
}

export interface AdapterRuntime {
  signal?: AbortSignal
  platform: string
  log: (message: string) => void
  /**
   * 收到消息就投进来。宿主负责建 Session、跑 `command → middleware → llm`。
   *
   * 连接握手中最多暂存 100 条消息与事件，注册后按到达顺序投递。
   */
  emitMessage(message: InboundMessage): void
  statusChanged?(reason?: string): void
  /** 非消息事件（加群、撤回、上线/下线……）原样转给模块。 */
  emitEvent?(event: string, payload: unknown): void
  /** 把 `<voice>` 里的文字合成音频；宿主没接 TTS 时返回空串。 */
  speak?(text: string): Promise<string>
  /** 宿主给这个平台的能力表：适配器可以用它回答 `bot.supports()`。 */
  supports?(capability: Capability): boolean
}

/** 面板「机器人列表」里一行的只读快照。 */
export interface AdapterInfo {
  platform: string
  id: string
  selfId: string
  status: string
  /** 适配器声明的显示名，没写就用 platform。 */
  name?: string
}

export interface AdapterSpec {
  /** 可投递的标准事件；省略表示上游没有声明。 */
  events?: readonly string[]
  /** 平台名，进 `Target.platform`：qq / discord / telegram …… */
  platform: string
  /**
   * 平台名要等读到配置才知道时用这个（比如 Satori 是协议层，真正的平台在配置里）。
   * 返回值优先于 `platform`。
   */
  resolvePlatform?(config: unknown): string | undefined
  /** 面板里展示的名字。 */
  name?: string
  /**
   * 这个适配器能渲染哪些元素。
   *
   * 适配器按平台能力渲染发送元素；插件可以用 `bot.supports()` 查询。
   */
  capabilities?: Capability[]
  /**
   * 连接并返回**已经上线**的 bot。失败就抛错，宿主不会把它注册进 bots。
   * 顺序固定：连接成功 → 进注册表 → 发 online；连接失败什么都不留下。
   */
  connect(config: any, runtime: AdapterRuntime): Promise<AdapterBot>
  /** 断开连接。没实现时只从注册表摘掉。 */
  disconnect?(bot: AdapterBot, config: any): Promise<void>
}

export interface AdapterHandle {
  bot: import('./protocol.ts').ConnectedBot
  /** 断开 + 摘注册表 + 发下线事件；重复调用无副作用。 */
  dispose(): Promise<void>
}
