const requests = new WeakSet();
const recently = new Map();
export function requestTurn(session) {
    const bot = session?.bot;
    if (!bot?.id ||
        !bot.platform ||
        !session.channelId ||
        !session.userId ||
        !['group', 'channel'].includes(session.type) ||
        session.userId === bot.selfId ||
        !session.content?.trim() ||
        requests.has(session))
        return false;
    const key = JSON.stringify([bot.platform, bot.id, bot.selfId, session.channelId]);
    const now = Date.now();
    if ((recently.get(key) ?? 0) > now)
        return false;
    if (recently.size >= 2048) {
        for (const [room, until] of recently)
            if (until <= now)
                recently.delete(room);
        if (recently.size >= 2048)
            return false;
    }
    recently.set(key, now + 30_000);
    requests.add(session);
    return true;
}
export function consumeTurnRequest(session) {
    return requests.delete(session);
}
