export function createOutboundGuard({ log }: { log: any }) {
  let outboundGuard: any = null

  function setOutboundGuard(fn: any) {
    outboundGuard = typeof fn === 'function' ? fn : null
    return outboundGuard !== null
  }

  function wantsOutbound(opts: any) {
    if (!outboundGuard || !opts) return false
    if (opts.outboundDone) return false
    return Boolean(opts.sourceModule || opts.enginePolicy)
  }

  function passOutbound(ask: any) {
    if (!outboundGuard) return { action: 'allow', reason: 'no-guard' }
    try {
      const r = outboundGuard(ask)
      return r === null
        ? { action: 'deny', reason: 'guard-null' }
        : r || { action: 'allow', reason: 'guard-ok' }
    } catch (error: any) {
      log.warn('出站门闸判定出错，本条按放行处理：', error && error.message)
      return { action: 'allow', reason: 'guard-error' }
    }
  }

  function settleOutbound(verdict: any, outcome: any) {
    const settle = verdict && verdict.settle
    if (typeof settle !== 'function') return
    try {
      settle(outcome)
    } catch (error: any) {
      log.warn(`出站结算失败（${outcome}）：`, error && error.message)
    }
  }

  return { setOutboundGuard, wantsOutbound, passOutbound, settleOutbound }
}
