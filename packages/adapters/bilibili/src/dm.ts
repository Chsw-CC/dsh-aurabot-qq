type Sequence = string | number
interface DirectRow {
  msg_seqno: Sequence
  msg_key: Sequence
  timestamp: number
  sender_uid: Sequence
  receiver_id: Sequence
  msg_type: number
  msg_status: number
  content: string
}

export async function unreadDirectMessages(
  session: { max_seqno: Sequence; ack_seqno?: Sequence; unread_count: number },
  cursor: bigint,
  startedSecond: number,
  ignoreOffline: boolean,
  fetchBefore: (end: bigint) => Promise<{ messages?: DirectRow[]; has_more?: number }>,
) {
  const ack = BigInt(session.ack_seqno || 0)
  const pending = new Map<bigint, DirectRow>()
  // end_seqno 是开区间。B 站序号不连续，上一页最小序号才是下一页的边界。
  let before = BigInt(session.max_seqno) + 1n
  while (before > cursor) {
    const page = await fetchBefore(before)
    let oldest = before
    let reachedStart = false
    for (const row of page.messages || []) {
      const seq = BigInt(row.msg_seqno)
      if (seq >= before) continue
      if (seq < oldest) oldest = seq
      // 已读状态由多个客户端共享，只用于判断哪些离线消息需要补收。
      const offline = row.timestamp < startedSecond
      if (seq <= cursor || (offline && (ignoreOffline || !session.unread_count || seq <= ack))) {
        reachedStart = true
      } else {
        pending.set(seq, row)
      }
    }
    if (reachedStart || !page.has_more || oldest === before) break
    before = oldest
  }
  return Array.from(pending).sort(([a], [b]) => a < b ? -1 : 1).map(([, row]) => row)
}
