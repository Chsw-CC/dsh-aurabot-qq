import { outboundPanelView } from "./outbound-view.js";
export function registerOutboundPolicyRoutes({ http, getConfig, setConfig, outbound, log }) {
    const { route, readBody } = http;
    route('/panel/outbound-policy', async (req) => {
        if (String(req?.method || 'GET').toUpperCase() === 'POST')
            return saveOutboundPolicy(req);
        return outboundView();
    });
    function saveOutboundPolicy(req) {
        return readBody(req).then((b) => {
            const patch = {};
            if (['pass', 'gate', 'broker'].includes(b.tier))
                patch.tier = b.tier;
            const wantActive = b.activePolicy;
            if (['auto', 'purpose'].includes(wantActive))
                patch.activePolicy = wantActive;
            if (!Object.keys(patch).length)
                return {
                    ok: false,
                    message: '没有可保存的字段（tier 只认 pass/gate/broker，activePolicy 只认 auto/purpose）',
                    outbound: outboundView().outbound,
                };
            const now = getConfig();
            const cur = (now.ext && now.ext.outboundPolicy) || {};
            setConfig({
                ...now,
                ...(patch.tier &&
                    now.outboundPolicy?.tier != null && {
                    outboundPolicy: { ...now.outboundPolicy, tier: patch.tier },
                }),
                ext: { ...now.ext, outboundPolicy: { ...cur, ...patch } },
            });
            if (patch.activePolicy)
                outbound?.setActivePolicy?.(patch.activePolicy);
            log.info(`面板已保存出站策略｜${Object.keys(patch)
                .map((k) => k + '=' + patch[k])
                .join(' ')}`);
            return outboundView();
        });
    }
    function outboundView() {
        let status = null;
        try {
            status = outbound ? outbound.status() : null;
        }
        catch (error) {
            log.warn('出站策略读状态失败：', error && error.message);
        }
        return { ok: true, outbound: status, view: outboundPanelView(status) };
    }
}
