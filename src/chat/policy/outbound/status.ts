import { readTier, resolveConfig } from './helpers.ts'
import { DEFAULT_TIER, KNOWN_STATES } from './constants.ts'

export function createStatus(deps: Record<string, any>) {
  const { getConfig, log, sources, currentMode, stats, items, saveLedger, getItem, ledgerArray, sweepExpired, trimLedger, stateOf, pickSource, effectiveActiveName, ensureOwnerFresh } = deps
  /** 查一条投递的状态。 */
  function statusOf(deliveryId) {
    try {
      ensureOwnerFresh()
      const it = getItem(deliveryId)
      if (!it) return { deliveryId: deliveryId === null || deliveryId === undefined ? null : String(deliveryId), state: 'unknown' }
      return {
        deliveryId: it.deliveryId,
        state: it.state,
        at: it.at,
        updatedAt: it.updatedAt,
        moduleId: it.moduleId,
        itemId: it.itemId,
        to: it.to,
        channel: it.channel,
        cause: it.cause,
        managed: it.managed !== false,
        ttl: it.ttl,
        dropReason: it.dropReason ?? null,
      }
    } catch (err) {
      stats.errors++
      return { deliveryId: null, state: 'unknown' }
    }
  }
  /** 账本快照（面板用），按 at 升序。 */
  function ledgerSnapshot() {
    try {
      ensureOwnerFresh()
      const dirty = sweepExpired()
      if (dirty) saveLedger()
      return ledgerArray().map((it) => ({ ...it }))
    } catch (err) {
      stats.errors++
      log(`[outbound-policy] ledgerSnapshot 异常已收敛：${err && err.message ? err.message : err}`)
      return []
    }
  }
  /** 面板/日志读状态。 */
  function status() {
    try {
      const cfg = resolveConfig(getConfig)
      const tier = readTier(cfg)
      // 惰性比对主人身份：变了先把旧 pending 作废，面板与判定口径一致
      ensureOwnerFresh(cfg)
      const picked = pickSource()
      const sourcesOut: Record<string, any> = {}
      for (const [name, p] of sources.entries()) {
        // 原因文本：设计稿 §8.1 要求面板能显示「为什么不在正常状态」。
        // 策略源按需提供 lastReason（最近一次拒绝的 reason 键）或 stateReason（当前态原因描述）；
        // 注意 reasonText(reason) 是「键→中文」的翻译函数，不能无参调用，所以这里不碰它。
        // 两者都没有就如实给 null，不编造。
        let reason = null
        try {
          const cur = p.stateReason !== null && p.stateReason !== undefined ? String(p.stateReason).trim() : ''
          const last = p.lastReason !== null && p.lastReason !== undefined ? String(p.lastReason).trim() : ''
          if (cur) reason = cur
          else if (last) reason = typeof p.reasonText === 'function' ? String(p.reasonText(last) || last) : last
        } catch (err) {
          stats.errors++
          log(`[outbound-policy] 策略源「${name}」取原因文本出错：${err && err.message ? err.message : err}`)
        }
        sourcesOut[name] = { state: stateOf(p), reason }
      }
      // 账本统计前先做一次 TTL 与上限维护（只读调用也不该返回脏数据）
      if (sweepExpired()) saveLedger()
      if (trimLedger()) saveLedger()
      const byState: Record<string, any> = {}
      for (const s of KNOWN_STATES) byState[s] = 0
      for (const it of items.values()) {
        byState[it.state] = (byState[it.state] || 0) + 1
      }
      let pending = 0
      for (const it of items.values()) if (it.state === 'pending') pending++
      const managed = tier !== 'pass' && Boolean(picked.policy) && Boolean(picked.ready)
      return {
        tier,
        activePolicy: effectiveActiveName(),
        activeMode: currentMode(),
        sources: sourcesOut,
        managed,
        stats: { ...stats },
        ledger: { pending, byState },
      }
    } catch (err) {
      stats.errors++
      log(`[outbound-policy] status 异常已收敛：${err && err.message ? err.message : err}`)
      return {
        tier: DEFAULT_TIER,
        activePolicy: null,
        activeMode: currentMode(),
        sources: {},
        managed: false,
        stats: { ...stats },
        ledger: { pending: 0, byState: {} },
      }
    }
  }
  return { statusOf, ledgerSnapshot, status }
}
