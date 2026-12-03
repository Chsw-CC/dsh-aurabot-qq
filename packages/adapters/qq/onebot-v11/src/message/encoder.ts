import { MessageEncoder } from '../../../../../../src/core/message/element/encoder.ts'
import { isElement, type Element, type ElementSource } from '../../../../../../src/core/message/element/element.ts'
import { needsVoiceResolve, resolveVoice, type VoiceResolver } from '../../../../../../src/core/message/element/voice-element.ts'
import { toOneBot, type OneBotSegment } from '../element.ts'
import { OneBotError } from '../client.ts'
import { planPokes, sendPoke } from './poke.ts'

type Target = { group_id?: string; user_id?: string }
type Call = (action: string, params: Record<string, unknown>, retries?: number) => Promise<unknown>

export class OneBotMessageEncoder extends MessageEncoder {
  private readonly segments: OneBotSegment[] = []
  private readonly action: string
  private attachmentError?: Error

  private readonly target: Target
  private readonly call: Call
  private readonly sender?: string
  private readonly speak?: VoiceResolver
  private readonly recordFile?: VoiceResolver
  private readonly log?: { warn(...args: any[]): void }

  constructor(target: Target, call: Call, sender?: string, speak?: VoiceResolver, recordFile?: VoiceResolver,
    log?: { warn(...args: any[]): void }) {
    super()
    this.target = target
    this.call = call
    this.sender = sender
    this.speak = speak
    this.recordFile = recordFile
    this.log = log
    this.action = target.group_id !== undefined ? 'send_group_msg' : 'send_private_msg'
  }

  // Native segments and plain strings are also accepted by the existing OneBot bot API.
  override async send(content: ElementSource): Promise<unknown> {
    if (typeof content === 'string' && !/[<&]/.test(content)) return this.submit(content.replace(/\[CQ:face(?:,[^\[\]]*)?\]/g, ''))
    if (Array.isArray(content) && content.length && content.every(segment => !isElement(segment))) {
      for (const segment of content as unknown as OneBotSegment[]) await this.append(segment)
      return this.submit(this.segments)
    }
    return super.send(content)
  }

  protected async visit(element: Element) {
    const elements = this.speak && needsVoiceResolve([element]) ? await resolveVoice([element], this.speak, this.log) : [element]
    for (const segment of toOneBot(elements)) {
      try { await this.append(segment) }
      catch (error) {
        if (segment.type !== 'record') throw error
        this.warnAttachment(segment, error)
      }
    }
  }

  private async append(segment: OneBotSegment) {
    if (segment.type === 'face') return
    if (segment.type === 'record' && this.recordFile && typeof segment.data.file === 'string') {
      segment = { ...segment, data: { ...segment.data, file: await this.recordFile(segment.data.file) } }
    }
    this.segments.push(segment)
  }

  private submit(message: string | OneBotSegment[]) {
    return message.length ? this.call(this.action, { ...this.target, message }) : { ok: false, skipped: true }
  }

  private warnAttachment(segment: OneBotSegment, error: Error) {
    this.attachmentError = error
    this.log?.warn('附件未发送（' + segment.type + '）：' + error.message)
  }

  private async sendBatch(message: OneBotSegment[], retries?: number): Promise<unknown> {
    const submit = (parts: OneBotSegment[]) => this.call(this.action, { ...this.target, message: parts }, retries)
    try {
      return await submit(message)
    } catch (error) {
      if (message.length < 2 || !uploadRejected(error)) throw error
      const receipts: unknown[] = []
      let pending: OneBotSegment[] = []
      for (const segment of message) {
        if (!['image', 'record', 'file', 'video'].includes(segment.type)) { pending.push(segment); continue }
        if (pending.length) { receipts.push(await submit(pending)); pending = [] }
        try { receipts.push(await submit([segment])) }
        catch (cause) {
          if (!uploadRejected(cause)) throw cause
          this.warnAttachment(segment, cause)
        }
      }
      if (pending.length) receipts.push(await submit(pending))
      if (!receipts.length) throw error
      return receipts.length === 1 ? receipts[0] : receipts
    }
  }

  protected async flush() {
    if (!this.segments.length) {
      if (this.attachmentError) throw this.attachmentError
      return { ok: false, skipped: true }
    }
    if (!this.segments.some(segment => segment.type === 'poke')) return this.sendBatch(this.segments)
    const receipts = []
    for (const step of planPokes(this.action, this.target, this.segments, this.sender)) {
      if (step.action === 'send_poke') receipts.push(await sendPoke(step.params, this.call))
      else receipts.push(await this.sendBatch(step.params.message as OneBotSegment[], 0))
    }
    return receipts.length === 1 ? receipts[0] : receipts
  }
}

function uploadRejected(cause: unknown): boolean {
  return cause instanceof OneBotError && !cause.transport && !cause.uncertain &&
    cause.outcome === 'rejected' && /upload|highway|上传/i.test(cause.message)
}
