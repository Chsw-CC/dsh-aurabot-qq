export async function unreadDirectMessages(session, cursor, startedSecond, ignoreOffline, fetchBefore) {
    const ack = BigInt(session.ack_seqno || 0);
    const pending = new Map();
    let before = BigInt(session.max_seqno) + 1n;
    while (before > cursor) {
        const page = await fetchBefore(before);
        let oldest = before;
        let reachedStart = false;
        for (const row of page.messages || []) {
            const seq = BigInt(row.msg_seqno);
            if (seq >= before)
                continue;
            if (seq < oldest)
                oldest = seq;
            const offline = row.timestamp < startedSecond;
            if (seq <= cursor || (offline && (ignoreOffline || !session.unread_count || seq <= ack))) {
                reachedStart = true;
            }
            else {
                pending.set(seq, row);
            }
        }
        if (reachedStart || !page.has_more || oldest === before)
            break;
        before = oldest;
    }
    return Array.from(pending)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([, row]) => row);
}
