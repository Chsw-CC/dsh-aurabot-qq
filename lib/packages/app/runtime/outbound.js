import { isOwnerRoom } from "../../../src/core/config/owners.js";
import { isOn } from "../../../src/core/config/state/switch.js";
import { acknowledged } from "../../../src/core/bot/send-events.js";
import { journalRoom } from "./journal.js";
import { normalize, toText } from "../../../src/core/message/element/element.js";
import { governedSend } from "../../../src/core/module/governance.js";
import { join } from 'node:path';
import { dataDir } from "../../../src/core/store/index.js";
import { createOutboundPolicy } from "../../../src/chat/policy/outbound/index.js";
import { createRoomPolicies } from "../../../src/chat/policy/proactive/index.js";
export function createOutboundRuntime({ getConfig, logger, hub, use }) {
    const dir = dataDir('modules-data', 'outbound-policy');
    const roomPolicies = createRoomPolicies({
        getConfig,
        getEngine: () => use('purpose'),
        dataDir: dir,
        log: logger.child('出站策略'),
    });
    const enginePolicies = new Map();
    const outbound = createOutboundPolicy({
        getConfig,
        dataDir: dir,
        log: (msg) => logger.child('出站策略').info(msg),
        send: async (to, text, meta = {}) => {
            const item = (meta && meta.item) || {};
            const moduleId = String(item.moduleId || '');
            const itemId = String(item.itemId || '');
            const policy = enginePolicies.get('purpose') || null;
            const role = item.reserveId ? 'speak' : 'review';
            let reservation;
            if (policy && item.managed && !policy.holds(item.reserveId)) {
                const ask = { to: String(to), sourceModule: moduleId, itemId, at: Date.now() };
                const result = role === 'speak' ? policy.reserve(ask) : policy.reserveReview(ask);
                if (!result?.ok)
                    return false;
                reservation = result.reserveId;
            }
            let outcome = 'failed';
            let finalText = String(text ?? '');
            try {
                const purpose = use('purpose');
                if (purpose && typeof purpose.brokerReview === 'function') {
                    const verdict = await purpose.brokerReview({
                        to: String(to),
                        text: finalText,
                        moduleId,
                        itemId,
                    });
                    if (verdict && verdict.ok && verdict.send === false)
                        return false;
                    if (verdict && verdict.ok && verdict.text)
                        finalText = verdict.text;
                }
                if ((item.managed !== false) !== isOwnerRoom(getConfig(), to))
                    return false;
                const r = await hub.deliver(String(to), finalText, {
                    userText: '【系统提醒，不是主人说的话】（代发·经目的引擎决断）',
                });
                const sent = Boolean(r && !r.silent && (r.failed ?? 0) === 0);
                outcome = sent ? 'sent' : 'failed';
                return sent;
            }
            catch (error) {
                outcome = 'uncertain';
                throw error;
            }
            finally {
                if (reservation)
                    policy.commit(reservation, { outcome }, role);
            }
        },
    });
    hub.setOutboundGuard?.((ask) => {
        const verdict = outbound.admit({
            to: ask.chatId,
            moduleId: ask.sourceModule || '',
            origin: ask.sourceModule ? 'module' : 'engine',
            cause: ask.cause || null,
            itemId: ask.itemId || null,
            at: Date.now(),
        });
        if (verdict.action === 'deny')
            return verdict;
        return {
            ...verdict,
            settle: (outcome) => {
                const oc = ['sent', 'queued', 'uncertain', 'failed'].includes(outcome) ? outcome : 'failed';
                if (verdict.reserveId)
                    outbound.commit(verdict.reserveId, { deliveryId: verdict.deliveryId, outcome: oc });
            },
        };
    });
    hub.setOutboundEngineResolver?.((name) => enginePolicies.get(String(name)) || null);
    function wirePolicySources() {
        if (!outbound)
            return;
        const cfg = getConfig();
        try {
            const pu = use('purpose');
            if (isOn(cfg.ext?.purpose) && pu) {
                outbound.registerPolicySource(roomPolicies);
                enginePolicies.set('purpose', roomPolicies);
                pu.setEnginePolicySource?.(roomPolicies);
            }
            else {
                outbound.unregisterPolicySource('purpose');
                enginePolicies.delete('purpose');
                use('purpose')?.setEnginePolicySource?.(null);
            }
            outbound.syncOwner();
            const rawActive = (cfg.ext?.outboundPolicy && cfg.ext.outboundPolicy.activePolicy) || 'auto';
            outbound.setActivePolicy?.(rawActive);
        }
        catch (error) {
            logger.child('出站策略').warn('策略源装配失败：', error && error.message);
        }
    }
    async function deliverModule(id, target, content, transmit, options) {
        const privateChat = target.type === 'private';
        if (!privateChat && !options?.proactive)
            return transmit();
        const elements = normalize(content);
        const room = journalRoom(target);
        const text = elements.every((el) => el.type === 'text') ? toText(elements) : '';
        const send = async () => {
            const receipt = await transmit();
            if (options?.proactive && acknowledged(receipt)) {
                const said = toText(elements) || elements.map((el) => '[' + el.type + ']').join(' ');
                if (said)
                    await hub.noteProactive?.(room, [{ type: 'text', data: { text: said } }], {
                        proactiveCause: options.proactiveCause || 'module:' + id,
                    });
            }
            return receipt;
        };
        return privateChat
            ? governedSend({ outbound, hub }, id, { chatId: room, text }, send, logger.child('出站策略'))
            : send();
    }
    return { outbound, wirePolicySources, deliverModule };
}
