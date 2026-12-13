import { setTimeout as wait } from 'node:timers/promises';
const rooms = new WeakMap();
function queueFor(bot, target) {
    let table = rooms.get(bot);
    if (!table)
        rooms.set(bot, (table = new Map()));
    const key = JSON.stringify([target.type, target.id]);
    let queue = table.get(key);
    if (!queue)
        table.set(key, (queue = { tail: Promise.resolve(), generation: new AbortController() }));
    return { table, key, queue };
}
function advance(bot, target, send, gap, cancel) {
    if (!Number.isFinite(gap) || gap < 0 || gap > 2147483647)
        throw RangeError('无效的队列间隔');
    const { table, key, queue } = queueFor(bot, target);
    if (cancel) {
        queue.generation.abort();
        queue.generation = new AbortController();
    }
    const signal = queue.generation.signal;
    const sent = queue.tail.then(() => (signal.aborted ? [] : send()));
    const tail = sent
        .then(async () => {
        if (gap && !signal.aborted)
            await wait(gap, undefined, { signal }).catch((error) => {
                if (!signal.aborted)
                    throw error;
            });
    })
        .catch(() => { });
    queue.tail = tail;
    void tail.then(() => {
        if (queue.tail === tail)
            table.delete(key);
    });
    return sent;
}
export function enqueueSend(bot, target, send, delay) {
    return advance(bot, target, send, delay, false);
}
export function cancelSends(bot, target, delay) {
    void advance(bot, target, async () => [], delay, true);
}
