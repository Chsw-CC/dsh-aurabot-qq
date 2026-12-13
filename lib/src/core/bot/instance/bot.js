import { isElement, normalize } from "../../message/element/element.js";
import { needsVoiceResolve, resolveVoice, } from "../../message/element/voice-element.js";
import { botUser, protocolMethods } from "./protocol.js";
export function wrapAdapterBot(bot, options) {
    const supports = (capability, type) => bot.supports(capability, type);
    const prepareElements = async (content) => {
        if (typeof content === 'string' && !/[<&]/.test(content))
            return content;
        if (typeof content !== 'string' &&
            !isElement(content) &&
            !(Array.isArray(content) && content.every(isElement)))
            return content;
        let elements = normalize(content);
        if (options.transform)
            elements = await options.transform(elements, wrapped);
        return elements;
    };
    const finalizeVoice = async (content) => {
        if (!options.speak || !supports('voice'))
            return content;
        if (typeof content !== 'string' &&
            !isElement(content) &&
            !(Array.isArray(content) && content.every(isElement)))
            return content;
        if (!needsVoiceResolve(content))
            return content;
        return resolveVoice(content, options.speak);
    };
    const prepare = async (content) => finalizeVoice(await prepareElements(content));
    const send = async (method, targetId, content, sendOptions) => {
        if (!options.allowed()) {
            options.log(`总开关关着（${bot.platform} 适配器没真发）→ ${method} ${targetId}`);
            return { ok: false, simulated: true };
        }
        const prepared = await prepareElements(content);
        if (prepared === '' || (Array.isArray(prepared) && !prepared.length))
            return { ok: false, skipped: true };
        const transmit = async (nextElements, changed) => {
            if (!options.allowed())
                return { ok: false, skipped: true };
            let payload = changed && nextElements
                ? typeof prepared === 'string' && nextElements.every((el) => el.type === 'text')
                    ? nextElements.map((el) => String(el.attrs?.content ?? '')).join('')
                    : nextElements
                : prepared;
            payload = await finalizeVoice(payload);
            if (!options.allowed())
                return { ok: false, skipped: true };
            return method === 'sendMessage'
                ? bot.sendMessage(targetId, payload, sendOptions)
                : bot.sendPrivateMessage(targetId, payload, sendOptions);
        };
        if (!options.events)
            return transmit();
        const elements = typeof prepared === 'string' ||
            isElement(prepared) ||
            (Array.isArray(prepared) && prepared.every(isElement))
            ? normalize(prepared)
            : [];
        return options.events(wrapped, method === 'sendPrivateMessage' ? 'private' : 'channel', targetId, elements, transmit);
    };
    const overrides = {
        get sid() {
            return `${bot.platform}:${bot.selfId}`;
        },
        get userId() {
            return bot.selfId;
        },
        get user() {
            return botUser(wrapped, bot);
        },
        get name() {
            return this.user.name;
        },
        get nick() {
            return this.user.nick;
        },
        get avatar() {
            return this.user.avatar;
        },
        get isActive() {
            return bot.status === 'connecting' || bot.status === 'online';
        },
        ...(options.instanceId && { id: options.instanceId }),
        supports,
        supportsEvent: (event) => {
            if (['login-added', 'login-updated', 'login-removed'].includes(event))
                return true;
            return bot.supportsEvent?.(event) ?? options.inboundEvents?.includes(event);
        },
        sendMessage: (channelId, content, sendOptions) => send('sendMessage', channelId, content, sendOptions),
        sendPrivateMessage: (userId, content, sendOptions) => send('sendPrivateMessage', userId, content, sendOptions),
    };
    const protocol = protocolMethods(bot, () => wrapped, options.allowed, options.error ?? options.log, prepare);
    const wrapped = new Proxy(bot, {
        get(target, prop) {
            if (typeof prop === 'string' && protocol.has(prop))
                return protocol.get(prop);
            if (Object.hasOwn(overrides, prop))
                return overrides[prop];
            const value = Reflect.get(target, prop, target);
            return typeof value === 'function' ? value.bind(target) : value;
        },
        set(target, prop, value) {
            return Reflect.set(target, prop, value, target);
        },
    });
    return wrapped;
}
