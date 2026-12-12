import type { ReplyElements } from '../../../../src/types/adapter/bot.ts'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { OutputScope } from '../context/context.ts'
import { currentPromptSources, type PromptSources } from '../../../../src/security/leak-guard.ts'

export function createDeliverySources(
  ownerRoom: (chatId: string) => boolean,
  secrets: (chatId: string) => Iterable<string>,
  warn: (message: string) => void,
  replyElements?: (chatId: string) => ReplyElements | undefined,
) {
  const outputSources = new Map<string, PromptSources>()
  const outputScope = new AsyncLocalStorage<OutputScope>()
  function sourcesFor(chatId: string) {
    let sources = outputSources.get(chatId)
    if (!sources) {
      sources = { chatId, system: new Map(), context: '', memory: [], userText: '' }
      outputSources.set(chatId, sources)
    }
    return sources
  }
  function cleaningFor(chatId: string) {
    const scope = outputScope.getStore()
    const sources =
      scope?.chatId === chatId
        ? scope.sources
        : (currentPromptSources() ?? outputSources.get(chatId))
    return {
      warn(message: string) {
        warn(chatId + '：' + message)
        if (scope?.chatId === chatId) scope.blocked = true
      },
      allowPromptEcho: scope?.chatId === chatId && scope.allowPromptEcho,
      promptSources: [
        ...(sources?.system.size ? sources.system.values() : secrets(chatId)),
        sources?.context ?? '',
        ...(sources?.memory ?? []),
      ],
      userText: sources?.userText ?? '',
      ownerPrivate: ownerRoom(chatId),
      replyElements: replyElements?.(chatId),
    }
  }
  return { outputScope, outputSources, sourcesFor, cleaningFor }
}
