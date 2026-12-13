const GROUP_IMAGE_WINDOW_MS = 5 * 60_000;
const SERIES_GAP_MS = 60_000;
export function groupImageBatches(fresh, triggers) {
    const cutoff = Date.now() - GROUP_IMAGE_WINDOW_MS;
    const batches = [];
    const active = new Map();
    for (const entry of fresh) {
        if (!entry.media?.length || entry.t < cutoff) {
            active.delete(entry.uid);
            continue;
        }
        let batch = active.get(entry.uid);
        if (!batch || entry.t - batch.at(-1).t > SERIES_GAP_MS) {
            batch = [];
            batches.push(batch);
            active.set(entry.uid, batch);
        }
        batch.push(entry);
    }
    const anchor = triggers.at(-1) || fresh.at(-1);
    if (!anchor)
        return [];
    const rank = (batch) => {
        if (batch.some((entry) => entry === anchor || (anchor.replyId && entry.mid === anchor.replyId)))
            return 3;
        if (batch.at(-1).t <= anchor.t)
            return batch[0].uid === anchor.uid ? 2 : 1;
        return 0;
    };
    return batches.sort((a, b) => rank(b) - rank(a) || b.at(-1).t - a.at(-1).t);
}
