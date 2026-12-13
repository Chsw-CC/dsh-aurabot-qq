import { AsyncLocalStorage } from 'node:async_hooks';
import { currentPromptSources } from "../../../../src/security/leak-guard.js";
export function createDeliverySources(ownerRoom, secrets, warn, replyElements) {
    const outputSources = new Map();
    const outputScope = new AsyncLocalStorage();
    function sourcesFor(chatId) {
        let sources = outputSources.get(chatId);
        if (!sources) {
            sources = { chatId, system: new Map(), context: '', memory: [], userText: '' };
            outputSources.set(chatId, sources);
        }
        return sources;
    }
    function cleaningFor(chatId) {
        const scope = outputScope.getStore();
        const sources = scope?.chatId === chatId
            ? scope.sources
            : (currentPromptSources() ?? outputSources.get(chatId));
        return {
            warn(message) {
                warn(chatId + '：' + message);
                if (scope?.chatId === chatId)
                    scope.blocked = true;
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
        };
    }
    return { outputScope, outputSources, sourcesFor, cleaningFor };
}
