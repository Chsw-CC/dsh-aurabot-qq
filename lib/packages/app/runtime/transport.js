import { renderComponents } from "../../../src/core/module/context/application.js";
import { currentSendSession } from "../../../src/core/bot/send-events.js";
import { sandboxAdapterId } from "../../../src/core/bot/sandbox.js";
import { accountOwners } from "../../../src/core/config/owners.js";
import { permits } from "../../../src/core/config/permissions.js";
import { canDelegate, commandKey } from "../../../src/chat/policy/rules/delegation.js";
import { oneBotAccountId, oneBotModule } from "../../../src/core/config/state/onebot.js";
import { acceptsInbound, defaultInboundAccess, listMembership, } from "../../../src/chat/inbound/filter/global-access.js";
import { isDeepStrictEqual } from 'node:util';
import { h, isElement, normalize, toText } from "../../../src/core/message/element/element.js";
import { platformNotice } from "../../../src/core/pipeline/notice.js";
import { dataDir, ensureDir } from "../../../src/core/store/index.js";
import { createQuoteHistory } from "../../../src/core/pipeline/quotes.js";
import { AdapterRegistry } from "../../../src/core/bot/adapter/registry.js";
import { wrapAdapterBot } from "../../../src/core/bot/instance/bot.js";
import { BotRegistry } from "../../../src/core/bot/instance/registry.js";
import { Pipeline } from "../../../src/core/pipeline/index.js";
import { commandPrefixesOf } from "../../../src/core/config/global.js";
import { targetOfBot } from "../../../src/core/bot/index.js";
import { inboundSession } from "../../../src/core/pipeline/session.js";
import { boundPersona } from "../../../src/persona/bindings.js";
import { personaScope, sessionWakeWords } from "../../../src/persona/personas.js";
import { redact } from "../../../src/core/support/log/redact.js";
function addressedToBot(bot, message, wakeWords) {
    if (message.type === 'private')
        return true;
    const elements = message.elements ?? [];
    if (bot.selfId &&
        elements.some((el) => (el.type === 'at' && el.attrs.type !== 'all' && String(el.attrs.id) === bot.selfId) ||
            (el.type === 'quote' &&
                el.children?.some((child) => child.type === 'author' && String(child.attrs.id) === bot.selfId))))
        return true;
    if (elements.some((el) => el.type === 'at'))
        return false;
    const text = elements.length
        ? elements
            .filter((el) => el.type === 'text')
            .map((el) => el.attrs.content)
            .join('')
        : message.content || '';
    return wakeWords.some((word) => word && text.includes(word));
}
export function createTransport({ getConfig, log, speak, emit, pairing, directory, database, beforeMessage, hasListeners, emitAsync, sendEvents, beforeEvent, respond, }) {
    let closed = false;
    const quotes = createQuoteHistory(() => {
        ensureDir(dataDir());
        return dataDir('quotes.db');
    }, database ?? (() => null));
    const pipeline = new Pipeline({
        allowCommand: (session, info) => permits(getConfig(), session.authority, 'commands') &&
            (info.authority < 4 || permits(getConfig(), session.authority, 'management') ||
                (session.authority < 4 && canDelegate(getConfig(), session, commandKey(info)))),
        onError: ({ stage, error }) => log.warn('管线 ' + stage + ' 出错', String(error)),
        getCommandOverrides: () => getConfig().commands,
    });
    const tails = new Map();
    function reserve(bot, type, channelId) {
        const key = JSON.stringify([bot.platform, bot.id, bot.selfId, type, channelId]);
        const previous = tails.get(key) ?? Promise.resolve();
        let finish;
        const done = new Promise((resolve) => { finish = resolve; });
        const tail = previous.then(() => done);
        tails.set(key, tail);
        void tail.then(() => { if (tails.get(key) === tail)
            tails.delete(key); });
        return { previous, finish };
    }
    const slots = new WeakMap();
    pipeline.onLlm(async (session) => {
        const slot = slots.get(session);
        if (slot)
            await slot.previous;
        try {
            return await respond(session);
        }
        finally {
            slot?.finish();
        }
    });
    const allowed = (_bot) => !closed && getConfig().enabled;
    function hasOwner(bot) {
        const instance = adapterRegistry.instanceOf(bot.platform, bot.id);
        if (instance === sandboxAdapterId)
            return true;
        return accountOwners(getConfig(), bot.platform, bot.id).some((owner) => (owner.role ?? 5) === 5);
    }
    function isCommandOwner(bot, message) {
        const cfg = getConfig();
        const scope = { platform: bot.platform, botId: bot.id };
        const bound = accountOwners(cfg, bot.platform, bot.id).some((owner) => owner.userId === message.userId && (owner.role ?? 5) === 5);
        if (!bound && adapterRegistry.instanceOf(bot.platform, bot.id) !== sandboxAdapterId)
            return false;
        if (directory.authority(scope, message) === 5)
            return true;
        const gate = cfg.inboundAccess ?? defaultInboundAccess;
        return (message.type !== 'private' &&
            listMembership(gate, bot, message) === 'blacklisted' &&
            listMembership({ ...gate, blockedGroups: [] }, bot, message) !== 'blacklisted' &&
            directory.level({ ...scope, kind: 'user', id: message.userId }) === 5);
    }
    async function dispatchInbound(bot, message, fromAdapter = false) {
        let slot;
        try {
            if (!allowed(bot))
                return;
            const gate = getConfig().inboundAccess;
            const code = message.content?.trim() || toText(message.elements ?? []).trim();
            if (/^AB-[a-f0-9]{20}$/i.test(code)) {
                if (fromAdapter &&
                    message.type === 'private' &&
                    listMembership(gate, bot, message) !== 'blacklisted' &&
                    directory.authority({ platform: bot.platform, botId: bot.id }, message) > 0 &&
                    pairing?.redeem(bot.platform, bot.id, bot.selfId, message.userId, code)) {
                    await directory.observe({ platform: bot.platform, botId: bot.id }, message);
                    await bot.sendPrivateMessage(message.userId, '已绑定此机器人。');
                }
                return;
            }
            if (!hasOwner(bot))
                return;
            const scope = { platform: bot.platform, botId: bot.id };
            const membership = listMembership(gate ?? defaultInboundAccess, bot, message);
            if (membership !== 'whitelisted') {
                if (isCommandOwner(bot, message)) {
                    const cfg = getConfig();
                    pipeline.config = {
                        commandPrefixes: commandPrefixesOf(cfg),
                        middlewareAfterCommand: !!cfg.middlewareAfterCommand,
                    };
                    const session = inboundSession(bot, message, pipeline, undefined, 5);
                    const result = await pipeline.dispatchOwnerCommand(session, async () => {
                        await directory.observe(scope, message);
                        return allowed(bot) && isCommandOwner(bot, message);
                    });
                    if (result)
                        return result;
                }
                if (membership === 'blacklisted')
                    await directory.observe(scope, message);
                else if (addressedToBot(bot, message, getConfig().chat?.triggers?.name === false
                    ? []
                    : sessionWakeWords(getConfig(), targetOfBot(bot, message.type, message.type === 'private' ? message.userId : message.channelId), message.userId)) &&
                    directory.authority(scope, message) >= 4) {
                    const preview = redact(code)
                        .replace(/[\r\n\t]+/g, ' ')
                        .slice(0, 160);
                    log.warn(`未回复管理员：会话不在白名单 · ${bot.platform}/${bot.id} · ${message.type === 'private' ? '私聊' : '群组/频道'} ${message.channelId} · 发送者 ${message.userId}`, preview);
                }
                return;
            }
            slot = reserve(bot, message.type, message.channelId);
            const authority = await directory.observe(scope, message);
            const nickname = directory.nickname?.({ ...scope, id: message.userId, kind: 'user' });
            if (nickname)
                message = { ...message, userName: nickname };
            if (!authority || beforeMessage(bot, message))
                return;
            emit('adapter/message', { ...message, platform: bot.platform, botId: bot.id });
            let reparsed = false;
            if (hasListeners('before-parse')) {
                const elements = message.elements ?? (message.content ? [h.text(message.content)] : []);
                const draft = {
                    platform: bot.platform,
                    botId: bot.id,
                    type: message.type,
                    channelId: message.channelId,
                    guildId: message.guildId,
                    userId: message.userId,
                    messageId: message.messageId,
                    elements: structuredClone(elements),
                };
                await emitAsync('before-parse', draft);
                if (Array.isArray(draft.elements) &&
                    draft.elements.every(isElement) &&
                    !isDeepStrictEqual(elements, draft.elements)) {
                    const parsed = normalize(draft.elements);
                    message = { ...message, elements: parsed, content: toText(parsed) };
                    reparsed = true;
                }
            }
            let quote;
            if (allowed(bot)) {
                try {
                    quote = await quotes.receive(bot, message);
                }
                catch (error) {
                    log.warn('引用记录不可用', String(error));
                }
            }
            if (!allowed(bot))
                return;
            const actor = { type: message.type, channelId: message.channelId, userId: message.userId };
            const session = inboundSession(bot, message, pipeline, quote, authority, (userId, level) => directory.authorize(scope, actor, userId, level));
            if (!session.content.trim() && !session.elements.length)
                return;
            slots.set(session, slot);
            session.reparsed = reparsed;
            const result = await personaScope.run(boundPersona(getConfig(), session.target, session.userId), async () => {
                if (hasListeners('message-created'))
                    await emitAsync('message-created', session);
                if (hasListeners('message'))
                    await emitAsync('message', session);
                if (!allowed(bot))
                    return;
                const cfg = getConfig();
                pipeline.config = {
                    commandPrefixes: commandPrefixesOf(cfg),
                    middlewareAfterCommand: !!cfg.middlewareAfterCommand,
                };
                if (pipeline.resolveSession(session, true))
                    slot?.finish();
                return pipeline.dispatch(session);
            });
            if (result?.error)
                log.error('处理消息出错', result.by, result.error);
            return result;
        }
        catch (error) {
            log.error('处理消息出错', String(error));
            return { handled: false, by: null, error: String(error) };
        }
        finally {
            slot?.finish();
        }
    }
    const botRegistry = new BotRegistry();
    const adapterRegistry = new AdapterRegistry({
        bots: botRegistry,
        log: (message) => log.info(message),
        speak,
        onLogin(type, bot, login) {
            const event = { type, timestamp: Date.now(), login };
            emit(type, {
                bot,
                botId: bot.id,
                platform: bot.platform,
                selfId: bot.selfId,
                login,
                event,
                timestamp: event.timestamp,
            });
        },
        onMessage: (bot, message) => dispatchInbound(bot, message, true),
        onEvent(platform, event, payload, bot) {
            try {
                if (!allowed(bot) || !hasOwner(bot))
                    return;
                const notice = platformNotice(event, payload, bot);
                if (event === 'chat-notice' &&
                    payload &&
                    typeof payload === 'object' &&
                    'action' in payload &&
                    ('resourceEvent' in payload || payload.action === 'file')) {
                    const actor = payload;
                    if (!acceptsInbound(getConfig().inboundAccess, bot, {
                        type: actor.type === 'private' ? 'private' : 'group',
                        channelId: String(actor.channelId ?? ''),
                        userId: String(actor.userId ?? ''),
                    }))
                        return;
                }
                const detail = event === 'message-deleted' && notice?.channelId && notice.messageId
                    ? {
                        type: notice.type,
                        userId: notice.userId,
                        operatorId: notice.data.operator?.id,
                        timestamp: notice.timestamp,
                        channelId: notice.channelId,
                        messageId: notice.messageId,
                        raw: payload,
                    }
                    : payload;
                if (event === 'message-deleted')
                    void quotes
                        .recall(bot, detail)
                        .catch((error) => log.warn('记录撤回失败', String(error)));
                const enqueue = (work) => {
                    const row = detail;
                    const slot = reserve(bot, row.type, row.channelId);
                    const self = bot.selfId;
                    void slot.previous.then(() => {
                        if (allowed(bot) && bot.selfId === self && botRegistry.get(bot.id, bot.platform) === bot)
                            return work();
                    }).catch((error) => log.warn('聊天事件处理失败', String(error))).finally(slot.finish);
                };
                if (beforeEvent(event, detail, bot, enqueue) === false)
                    return;
                if (event === 'chat-notice') {
                    const resource = payload
                        ?.resourceEvent;
                    if (resource && bot.supportsEvent?.(resource.name)) {
                        emit(resource.name, platformNotice(resource.name, resource.data, bot, true));
                    }
                }
                if (notice)
                    emit(event, notice);
                emit('adapter/' + event, { platform, botId: bot.id, payload: detail });
            }
            catch (error) {
                log.warn('适配器事件 ' + event + ' 处理出错', String(error));
            }
        },
        wrapBot: (bot, spec, instanceId) => {
            const wrapped = wrapAdapterBot(bot, {
                transform: (nodes, current) => renderComponents(pipeline, nodes, currentSendSession() ?? {
                    type: 'send',
                    bot: current,
                    platform: current.platform,
                    selfId: current.selfId,
                }),
                inboundEvents: spec.events,
                instanceId: instanceId &&
                    oneBotAccountId(instanceId, getConfig().modules[oneBotModule]?.legacyOneBotInstances),
                events: sendEvents,
                error: (message) => log.error(message),
                allowed: () => allowed(wrapped) && botRegistry.get(wrapped.id, wrapped.platform) === wrapped,
                log: (message) => log.info(message),
                speak,
            });
            return wrapped;
        },
    });
    return {
        botRegistry,
        adapterRegistry,
        pipeline,
        dispatchInbound,
        closeQuoteHistory() {
            closed = true;
            quotes.close();
        },
    };
}
