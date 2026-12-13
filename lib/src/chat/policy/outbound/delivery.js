export function createDelivery(deps) {
    const { ensureOwnerFresh, log, currentDeliverer, commit, stats, saveLedger, getItem, ledgerArray, setState, sweepExpired, } = deps;
    function deliverItem(item) {
        if (!item)
            return { deliveryId: null, state: 'unknown' };
        ensureOwnerFresh();
        if (item.state !== 'pending' || !currentDeliverer())
            return { deliveryId: item.deliveryId, state: item.state };
        setState(item, 'sending');
        saveLedger();
        let result;
        try {
            result = currentDeliverer()(item.to, item.text, { link: item.link, item });
        }
        catch (err) {
            return finishDeliverError(item, err);
        }
        if (result && typeof result.then === 'function') {
            return result.then((r) => finishDeliver(item, r), (err) => finishDeliverError(item, err));
        }
        return finishDeliver(item, result);
    }
    function finishDeliver(item, result) {
        if (result) {
            setState(item, 'sent');
            stats.committed++;
        }
        else {
            setState(item, 'failed', { dropReason: 'deliverer-returned-falsey' });
            stats.committed++;
        }
        saveLedger();
        settleForItem(item);
        return { deliveryId: item.deliveryId, state: item.state };
    }
    function finishDeliverError(item, err) {
        const message = String(err && err.message ? err.message : err).slice(0, 200);
        const uncertain = /超时|timeout|timed out|abort|ECONNRESET|断线|not connected|未连接/i.test(message);
        setState(item, uncertain ? 'uncertain' : 'failed', { dropReason: message });
        saveLedger();
        stats.committed++;
        settleForItem(item);
        log(`[outbound-policy] 投递${uncertain ? '结果未明' : '失败'}（${item.deliveryId}）：${message}`);
        return { deliveryId: item.deliveryId, state: item.state };
    }
    function settleForItem(item) {
        if (!item.reserveId)
            return;
        try {
            const outcome = item.state === 'sent' ? 'sent' : item.state === 'uncertain' ? 'uncertain' : 'failed';
            commit(item.reserveId, { deliveryId: item.deliveryId, outcome });
        }
        catch (err) {
            log(`[outbound-policy] 结算预占失败（${item.deliveryId}）：${err && err.message ? err.message : err}`);
        }
    }
    function awaitDeliver(deliveryId) {
        return deliverItem(getItem(deliveryId));
    }
    function flushPending(limit = 20) {
        if (!currentDeliverer())
            return { ok: true, flushed: 0, skipped: 0 };
        ensureOwnerFresh();
        sweepExpired();
        const list = ledgerArray()
            .filter((it) => it.state === 'pending' && typeof it.text === 'string')
            .slice(0, Math.max(1, Number(limit) || 20));
        for (const it of list)
            deliverItem(it);
        saveLedger();
        return { ok: true, flushed: list.length, skipped: 0 };
    }
    return { awaitDeliver, flushPending };
}
