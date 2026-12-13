import { roomKey } from "../bot/room.js";
import { AsyncLocalStorage } from 'node:async_hooks';
const scope = new AsyncLocalStorage();
export function sessionOwner(sessionId) {
    const value = scope.getStore();
    if (!value)
        return undefined;
    return value.active && value.sessionId === sessionId && value.owner();
}
export async function withSessionOwner(sessionId, owner, run) {
    const current = { sessionId, owner, active: true };
    try {
        return await scope.run(current, () => run(() => current.active));
    }
    finally {
        current.active = false;
    }
}
export function createDialogue(options) {
    return {
        async respond(session, prompt, active, extras = () => [], beforeTool) {
            const { sessionId } = prompt;
            const turn = Symbol();
            const owner = () => active() && options.isOwner(session);
            return withSessionOwner(sessionId, owner, (live) => options.generate(prompt, {
                active: () => live() && active(),
                beforeTool,
                available: () => {
                    if (!live() || !active())
                        return [];
                    const target = session.target;
                    const primary = extras();
                    const names = new Set(primary.map((t) => t.name));
                    const registered = options.tools({
                        sessionId,
                        session,
                        actors: () => [session.userId],
                        sourceMessage: (id) => {
                            if (!live() || !active() || !id || id !== session.messageId)
                                return;
                            const text = session.elements
                                .filter((el) => el.type === 'text')
                                .map((el) => String(el.attrs.content ?? ''))
                                .join('');
                            const authority = options.authority?.(session) ?? (owner() ? session.authority : 0);
                            return { userId: session.userId, text, authority };
                        },
                        target,
                        images: prompt.images,
                        level: owner() && session.isPrivate ? 'full' : 'social',
                        chat: {
                            kind: session.type,
                            chatId: roomKey(target),
                            userId: session.userId,
                            channelId: session.channelId,
                        },
                    }, { turn, current: () => live() && active() });
                    return [...primary, ...registered.filter((t) => !names.has(t.name))];
                },
            }));
        },
    };
}
