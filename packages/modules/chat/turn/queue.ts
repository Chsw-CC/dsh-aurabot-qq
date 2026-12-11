import { promptMessage, type PromptMessageRow } from '../format/prompt-message.ts'
import type { Element } from '../../../../src/core/message/element/element.ts'
import { completionScore, isConversationLeadIn } from './completeness.ts'
import { mediaLimits } from '../../../../src/core/message/media/limits.ts'
import { type ContentBlock } from '../context/context.ts'
import { isSessionBackoff } from '../../../../src/chat/session-backoff.ts'
import { isOwner } from '../../../../src/chat/policy/rules/access.ts'

type PrivateMessage = { row: PromptMessageRow; body: Element[]; quote?: string }

function renderWindow(texts: Array<string | PrivateMessage>) {
  const seenSenders = new Set<string>()
  return texts
    .map((item) =>
      typeof item === 'string'
        ? item
        : promptMessage(item.row, item.body, item.quote, '', seenSenders),
    )
    .join('\n')
}

export function createTurnQueue({
  getConfig,
  log,
  isDisposed,
  turnGuard,
  groups,
  stats,
  classify = completionScore,
  groupPrompt,
  lastSpeaker,
  pushToSession,
  cancelActiveTurn,
}: any) {
  const {
    groupChatAllowed,
    pending,
    RANK,
    isBusy,
    running,
    busyTurns,
    turnSignature,
    busySessions,
    clearRunning,
    busy,
  } = turnGuard
  const { groupRefs, groupEngagedRun, groupInterjects, groupMusts } = groups

  function enqueue(
    chat,
    content,
    senderId,
    wantVoice,
    mode = 'must',
    extra: {
      messageId?: string
      userText?: string
      forwardCaption?: string
      privateMessage?: PrivateMessage
      groupEntry?: any
      turnNotes?: string[]
    } = {},
  ) {
    if (!groupChatAllowed(chat.chatId)) return
    if (!chat.replyTo && isBusy(chat.chatId)) {
      const activeToken = busyTurns.get(chat.chatId)
      const canInterrupt =
        activeToken &&
        activeToken.interruptible !== false &&
        !activeToken.superseded &&
        (chat.kind === 'private' ||
          activeToken.replySenders?.has(String(senderId)) ||
          mode === 'must')
      if (canInterrupt) {
        activeToken.superseded = true
        activeToken.interrupted = true
        try {
          activeToken.delivery?.abort()
        } catch {}
        cancelActiveTurn?.(chat.chatId)
        log.info?.(`${chat.chatId}：收到新消息，打断当前可打断思考并等待对方说完`)
      }
    }
    const head = pending.get(chat.chatId)
    const p = (!chat.replyTo && head) || {
      chat,
      texts: [],
      queryTexts: [],
      utterances: new Map(),
      groupEntries: [],
      images: [],
      turnNotes: [],
      senders: new Set(),
      messageIds: new Set<string>(),
      wantVoice: false,
      timer: null,
      firstAt: Date.now(),
      mode,
      count: 0,
    }
    if (extra.messageId && extra.messageId !== '0') p.messageIds.add(extra.messageId)
    if (extra.userText) p.queryTexts.push(extra.userText)
    for (const note of extra.turnNotes || []) {
      if (note && !p.turnNotes.includes(note)) p.turnNotes.push(note)
    }
    p.chat = chat
    if (extra.groupEntry) {
      p.groupEntries.push(extra.groupEntry)
      if (p.groupEntries.length > 20) p.groupEntries.shift()
    }
    p.count++
    if ((RANK[mode] || 3) > (RANK[p.mode] || 3)) p.mode = mode
    if (extra.privateMessage) p.texts.push(extra.privateMessage)
    for (const c of content) {
      if (c.type === 'text') p.texts.push(c.text)
      else if (c.type === 'image' && p.images.length < mediaLimits(getConfig().media).maxImages)
        p.images.push(c)
    }
    if (senderId) p.senders.add(String(senderId))
    p.wantVoice = p.wantVoice || wantVoice
    if (chat.replyTo && head) {
      head.following ??= []
      head.following.push(p)
      p.waiting = true
      if (!isBusy(chat.chatId))
        void flush(chat.chatId).catch((error) => log.error('提交评论失败：', error.message))
      return
    }
    pending.set(chat.chatId, p)
    p.waiting = false
    if (chat.replyTo) {
      void flush(chat.chatId).catch((error) => log.error('提交评论失败：', error.message))
      return
    }
    const received = Date.now()
    const latest = (extra.forwardCaption ?? extra.userText)?.trim() || ''
    const previous = p.utterances.get(senderId)
    const text = [previous?.text, latest].filter(Boolean).join('\n').slice(-240)
    const shortFragment = /^\p{Script=Han}{1,4}$/u.test(latest)
    const shortRun = shortFragment ? (previous?.shortRun || 0) + 1 : 0
    const explicitEnding =
      /[。！？!?～~了啦吗呢吧呀嘛哦喔哟哈啊的]$/u.test(latest) ||
      /^(好的?|收到|谢谢|明白|可以|没错|嗯嗯?)$/u.test(latest)
    const incomplete = received + 15_000
    const fragmentRun = shortRun >= 3 && !explicitEnding
    const quietUntil = received + 5000

    const awaitingCaption = extra.forwardCaption !== undefined && !latest
    const state = { text, shortRun, readyAt: latest ? quietUntil : received }
    p.utterances.set(senderId, state)
    const current = () =>
      !isDisposed() && pending.get(chat.chatId) === p && p.utterances.get(senderId) === state
    const schedule = () => {
      clearTimeout(p.timer)
      const readyAt = Math.max(
        ...Array.from(p.utterances.values(), (part: typeof state) => part.readyAt),
      )
      const at = Math.min(p.firstAt + getConfig().chat.maxInputWaitSec * 1000, readyAt)
      p.timer = setTimeout(
        () => {
          if (!isDisposed() && pending.get(chat.chatId) === p)
            void flush(chat.chatId).catch((error) => log.error('提交聊天消息失败：', error.message))
        },
        Math.max(0, at - Date.now()),
      )
      p.timer.unref?.()
    }
    if (awaitingCaption || fragmentRun || isConversationLeadIn(latest)) {
      state.readyAt = incomplete
      schedule()
      return
    }
    schedule()
    if (!latest) return
    void (async () => {
      try {
        const score = await classify(text, current, getConfig().github)
        if (!current() || score === undefined) return
        const tail =
          previous && shortFragment && !explicitEnding && score >= 0.8
            ? await classify(latest, current, getConfig().github)
            : score
        if (!current() || tail === undefined) return
        state.readyAt = Math.min(score, tail) < 0.8 ? incomplete : quietUntil
        log.debug?.(`连发判断 ${chat.chatId}：完整度 ${Math.min(score, tail).toFixed(3)}`)
        if (
          state.readyAt <= Date.now() &&
          [...p.utterances.values()].every((part) => part.readyAt <= Date.now())
        ) {
          await flush(chat.chatId)
        } else schedule()
      } catch (error) {
        log.debug?.('完整性判断暂不可用：' + error.message)
      }
    })()
  }

  function retainSessionMessages(chatId, p, content) {
    if (p.chat.kind === 'group') {
      p.retryContent = content
      p.retryArchiveMessages = p.archiveMessages
      p.retryQuery = p.query
      p.retrySpeakers = p.speakers
      p.retryRefs = groupRefs.get(p.chat.chatId) || {}
      p.images = []
    }
    const next = pending.get(chatId)
    if (next && p.chat.replyTo) {
      clearTimeout(next.timer)
      p.following = [next, ...(next.following ?? [])]
      delete next.following
    } else if (next) {
      clearTimeout(next.timer)
      p.texts.push(...next.texts)
      p.queryTexts.push(...next.queryTexts)
      p.groupEntries = [...p.groupEntries, ...next.groupEntries].slice(-20)
      for (const [id, state] of next.utterances) p.utterances.set(id, state)
      p.images = [...p.images, ...next.images].slice(0, mediaLimits(getConfig().media).maxImages)
      for (const note of next.turnNotes || []) {
        if (note && !p.turnNotes.includes(note)) p.turnNotes.push(note)
      }
      for (const id of next.messageIds) p.messageIds.add(id)
      for (const sender of next.senders) p.senders.add(sender)
      p.count += next.count
      p.wantVoice ||= next.wantVoice
      if ((RANK[next.mode] || 3) > (RANK[p.mode] || 3)) p.mode = next.mode
    }
    p.waiting = false
    p.timer = null
    pending.set(chatId, p)
  }

  async function flush(chatId) {
    if (isDisposed()) return
    const p = pending.get(chatId)
    if (!p) return
    clearTimeout(p.timer)
    if (!groupChatAllowed(chatId)) {
      pending.delete(chatId)
      return
    }

    if (
      isBusy(chatId) &&
      p.chat.kind === 'private' &&
      running.has(chatId) &&
      !busyTurns.get(chatId)?.superseded &&
      busyTurns.get(chatId)?.interruptible !== false
    ) {
      pending.delete(chatId)
      if (p.count > 1) log.info(`${chatId}：合并了 ${p.count} 条消息一起插给她`)
      const content: ContentBlock[] = [{ type: 'text', text: renderWindow(p.texts) }, ...p.images]
      const query = p.queryTexts.join('\n')
      const [first, ...rest] = [...p.senders]
      try {
        await pushToSession(p.chat, content, first, {
          wantVoice: p.wantVoice,
          extraSenders: rest,
          queryText: query,
          messageId: [...p.messageIds].at(-1),
          quoteIds: [...p.messageIds],
          turnNotes: p.turnNotes,
          steer: true,
          turnToken: busyTurns.get(chatId),
        })
      } catch (error) {
        if (isSessionBackoff(error)) {
          retainSessionMessages(chatId, p, content)
          return
        }
        stats.bump('errors')
        log.error(`插话进 DSH 失败（${chatId}）：`, error.message)
      }
      return
    }

    if (isBusy(chatId)) {
      p.waiting = true
      return
    }
    const following = p.following?.shift()
    if (following) {
      following.following = p.following
      pending.set(chatId, following)
    } else pending.delete(chatId)
    delete p.following
    if (p.count > 1) log.info(`${chatId}：合并了 ${p.count} 条消息一起交给她`)
    let content
    const turnToken = {
      signature: turnSignature(chatId),
      replyTo: p.chat.replyTo,
      replySenders: p.senders,
      superseded: false,
      interruptible: true,
      interrupted: false,
      delivery: new AbortController(),
    }
    busyTurns.set(chatId, turnToken)
    busySessions.delete(chatId)
    clearRunning(chatId)
    busy.set(chatId, Date.now())
    try {
      if (p.chat.kind === 'group') {
        groupEngagedRun.set(
          chatId,
          p.mode === 'engaged' ? (groupEngagedRun.get(chatId) || 0) + 1 : 0,
        )
        if (p.mode === 'interject') {
          const arr = (groupInterjects.get(chatId) || []).filter((t) => Date.now() - t < 3600_000)
          arr.push(Date.now())
          groupInterjects.set(chatId, arr)
        }

        if (p.mode === 'must' && ![...p.senders].some((id) => isOwner(getConfig(), id, p.chat))) {
          const arr = (groupMusts.get(chatId) || []).filter((t) => Date.now() - t < 3600_000)
          arr.push(Date.now())
          groupMusts.set(chatId, arr)
        }
        const refOffset = Math.max(0, ...Object.keys(p.retryRefs || {}).map(Number))
        const retainedImages = (p.retryContent || []).filter(
          (block) => block.type === 'image',
        ).length
        const imageRoom = Math.max(
          0,
          mediaLimits(getConfig().media).maxImages - p.images.length - retainedImages,
        )
        const gp = await groupPrompt(
          p.chat,
          p.mode,
          imageRoom,
          refOffset,
          p.groupEntries,
          (p.seenSenders ??= new Set<string>()),
        )
        if (isDisposed() || busyTurns.get(chatId) !== turnToken) return
        if (gp.speakers.length) lastSpeaker.set(chatId, [...p.senders].pop() || gp.speakers.at(-1))
        const freshContent = [{ type: 'text', text: gp.text }, ...p.images, ...(gp.images || [])]

        if (p.retryRefs)
          groupRefs.set(p.chat.chatId, { ...p.retryRefs, ...groupRefs.get(p.chat.chatId) })
        const retainedIds = new Set((p.retryArchiveMessages || []).map((message) => message.id))
        content = p.retryContent
          ? [...p.retryContent, ...(gp.freshCount ? freshContent : [])]
          : freshContent
        p.query = [p.retryQuery, gp.query].filter(Boolean).join('\n')
        p.speakers = [...new Set([...(p.retrySpeakers || []), ...gp.speakers])]
        p.autoReply = gp.autoReply
        p.archiveMessages = [
          ...(p.retryArchiveMessages || []),
          ...gp.archiveMessages.filter((message) => !retainedIds.has(message.id)),
        ]
        for (const note of gp.turnNotes || []) {
          if (note && !p.turnNotes.includes(note)) p.turnNotes.push(note)
        }
        p.directRequester = gp.directRequester
      } else {
        content = [{ type: 'text', text: renderWindow(p.texts) }, ...p.images]
      }
      const [first, ...rest] = [...p.senders]

      const query = p.query ?? p.queryTexts.join('\n')
      await pushToSession(p.chat, content, first, {
        wantVoice: p.wantVoice,
        extraSenders: rest,
        queryText: query,
        speakers: p.speakers,
        autoReply: p.autoReply,
        messageId: [...p.messageIds].at(-1),
        quoteIds:
          p.chat.kind === 'group'
            ? Object.values<{ mid: string }>(groupRefs.get(p.chat.chatId) || {}).map(
                (row) => row.mid,
              )
            : [...p.messageIds],
        turnNotes: p.turnNotes,
        turnToken,
        archiveMessages: p.archiveMessages,
        directRequester: p.directRequester,
      })
    } catch (error) {
      if (isSessionBackoff(error)) {
        retainSessionMessages(chatId, p, content)
        busy.delete(chatId)
        clearRunning(chatId)
        return
      }
      release(chatId, turnToken)
      stats.bump('errors')
      log.error(`转进 DSH 失败（${chatId}）：`, error.message)
    }
  }

  function release(chatId, owner?) {
    if (isDisposed()) return
    if (owner && typeof owner === 'object') {
      if (busyTurns.get(chatId) !== owner) return
    } else if (owner && busySessions.get(chatId) !== owner) return
    busy.delete(chatId)
    busySessions.delete(chatId)
    busyTurns.delete(chatId)
    clearRunning(chatId)
    const p = pending.get(chatId)
    if (p && p.waiting) {
      p.waiting = false
      flush(chatId).catch(() => {})
    }
  }

  return { enqueue, release }
}
