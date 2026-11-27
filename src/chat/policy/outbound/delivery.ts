
export function createDelivery(deps: Record<string, any>) {
  const { log, currentDeliverer, commit, submit, reservedByItem, stats, saveLedger, getItem, ledgerArray, setState, sweepExpired } = deps
  /**
   * 把已落账的条目真正发出去，并把账本状态推进到位：
   * pending → sending → sent / failed / uncertain。
   *
   * 返回体给调用方（模块）用：模块只需要判断 `state` 是否算发出去了，
   * 不必自己关心发送、超时、状态回写这些事——这就是「不给模块加负担」的落点。
   * 失败与结果未明的区分沿用 hub 的口径：明确失败（开关关着/调试模式/参数非法）算 failed，
   * 网关超时这种「不知道发没发出去」算 uncertain，且不重试（避免重复打扰）。
   */
  function deliverItem(item) {
    if (!item) return { deliveryId: null, state: 'unknown' }
    if (!currentDeliverer()) return { deliveryId: item.deliveryId, state: item.state }
    setState(item, 'sending')
    saveLedger()
    let result
    try {
      result = currentDeliverer()(item.to, item.text, { link: item.link, item })
    } catch (err) {
      // 同步抛错：这里**不能**一律当「明确失败」。投递器同步抛出的多半是网关/参数问题，
      // 其中超时、断线这类「可能已经发出去了」必须算 uncertain（不退款、不重试），
      // 否则会当作失败再发一遍，造成重复打扰。判据与异步分支共用一套。
      return finishDeliverError(item, err)
    }
    // 异步结果：投递器返回 Promise 时等它；返回普通值也照常处理
    if (result && typeof result.then === 'function') {
      return result.then((r) => finishDeliver(item, r), (err) => finishDeliverError(item, err))
    }
    return finishDeliver(item, result)
  }
  /** 投递成功/明确失败的收尾。 */
  function finishDeliver(item, result) {
    // 投递器的约定：返回真值 = 已发出；返回 null/undefined/false = 没发出去。
    // 抛错且是「结果不确定」类（超时/断线）由 finishDeliverError 处理。
    if (result) {
      setState(item, 'sent')
      stats.committed++
    } else {
      setState(item, 'failed', { dropReason: 'deliverer-returned-falsey' })
      stats.committed++
    }
    saveLedger()
    settleForItem(item)
    return { deliveryId: item.deliveryId, state: item.state }
  }
  /** 投递抛错的收尾：区分「明确失败」与「结果未明」，未明的不重试也不退款。 */
  function finishDeliverError(item, err) {
    const message = String(err && err.message ? err.message : err).slice(0, 200)
    const uncertain = /超时|timeout|timed out|abort|ECONNRESET|断线|not connected|未连接/i.test(message)
    setState(item, uncertain ? 'uncertain' : 'failed', { dropReason: message })
    saveLedger()
    stats.committed++
    settleForItem(item)
    log(`[outbound-policy] 投递${uncertain ? '结果未明' : '失败'}（${item.deliveryId}）：${message}`)
    return { deliveryId: item.deliveryId, state: item.state }
  }
  /**
   * 条目投递完成后结算它挂着的门闸预占。
   * uncertain 一律按 uncertain 结算（不退款、不重试），与设计稿 §4 一致。
   */
  function settleForItem(item) {
    if (!item || !item.key) return
    const verdict = reservedByItem.get(item.key)
    if (!verdict) return
    reservedByItem.delete(item.key)
    if (!verdict.reserveId) return
    try {
      const outcome = item.state === 'sent' ? 'sent' : item.state === 'uncertain' ? 'uncertain' : 'failed'
      commit(verdict.reserveId, { deliveryId: item.deliveryId, outcome })
    } catch (err) {
      log(`[outbound-policy] 结算预占失败（${item.deliveryId}）：${err && err.message ? err.message : err}`)
    }
  }
  /** submit 内部用：发一条刚落账的条目并返回结果。 */
  function awaitDeliver(deliveryId) {
    return deliverItem(getItem(deliveryId))
  }
  /**
   * 异步补发：把账本里 pending 的条目重新尝试一遍（宿主可选调用，例如启动后恢复）。
   * 只处理 pending，且**不改约**：过了 TTL 的已经被 sweepExpired 置 expired，不会发出去。
   * 同一 deliveryId 不会被重复投递（发送前先置 sending）。
   */
  function flushPending(limit = 20) {
    if (!currentDeliverer()) return { ok: true, flushed: 0, skipped: 0 }
    sweepExpired()
    const list = ledgerArray().filter((it) => it.state === 'pending').slice(0, Math.max(1, Number(limit) || 20))
    for (const it of list) deliverItem(it)
    saveLedger()
    return { ok: true, flushed: list.length, skipped: 0 }
  }
  return { awaitDeliver, flushPending }
}
