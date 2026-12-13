import { randomUUID } from 'node:crypto';
import { enqueueSend, cancelSends } from "./send-queue.js";
import { loginSnapshot } from "../bot/instance/protocol.js";
import { acknowledged, sentIds, observeChannel, withSendSession } from "../bot/send-events.js";
import { targetOfBot } from "../bot/index.js";
import { assertCommandActive, waitForMessage } from "./prompt.js";
import { h, isElement, normalize, toText } from "../message/element/element.js";
export const SENT_LOG_MAX = 5;
export const SENT_TEXT_MAX = 300;
function sentTextOf(content) {
    if (typeof content === 'string')
        return content.trim();
    if (isElement(content) || Array.isArray(content)) {
        try {
            return toText(content).trim();
        }
        catch {
            return '';
        }
    }
    return String(content ?? '').trim();
}
export class Session {
    author;
    channelName;
    guildName;
    event;
    get selfId() {
        return this.bot.selfId;
    }
    authority;
    grant;
    bot;
    type;
    channelId;
    userId;
    userName;
    content;
    reparsed = false;
    sn;
    messageId;
    replyTo;
    get id() {
        return this.messageId;
    }
    guildId;
    elements;
    timestamp;
    raw;
    quote;
    parent;
    target;
    pipeline;
    sentCount = 0;
    sentLog = [];
    constructor(init, parent) {
        this.grant = parent?.grant ?? init.grant;
        this.authority = parent?.authority ?? init.authority ?? 1;
        this.quote = init.quote;
        this.raw = init.raw;
        this.parent = parent;
        this.bot = init.bot;
        this.type = init.type;
        this.channelId = init.channelId;
        this.userId = init.userId;
        this.userName = init.userName ?? '';
        this.content = init.content;
        this.messageId = init.messageId;
        this.replyTo = init.replyTo;
        this.sn = init.sn;
        this.guildId = init.guildId;
        this.elements = init.elements ?? (init.content ? [h.text(init.content)] : []);
        this.timestamp = init.timestamp ?? Date.now();
        this.target = targetOfBot(init.bot, init.type, init.type === 'private' ? init.userId : init.channelId);
        this.pipeline = init.pipeline;
        this.author = init.author ?? parent?.author ?? { id: this.userId, name: this.userName };
        this.channelName = init.channelName ?? parent?.channelName;
        this.guildName = init.guildName ?? parent?.guildName;
        this.event = parent?.event ?? {
            id: init.eventId ?? randomUUID(),
            sn: init.sn,
            type: 'message-created',
            timestamp: this.timestamp,
            login: loginSnapshot(this.bot),
            user: this.author,
            channel: { id: this.channelId, type: this.isDirect ? 1 : 0, name: this.channelName },
            guild: this.guildId ? { id: this.guildId, name: this.guildName } : undefined,
            message: {
                id: this.messageId,
                content: this.content,
                elements: this.elements,
                quote: this.quote,
            },
        };
    }
    async authorize(userId, level) {
        if (!this.grant)
            throw new Error('此会话没有授权能力');
        await this.grant(userId, level);
    }
    get platform() {
        return this.bot.platform;
    }
    get isDirect() {
        return this.type === 'private';
    }
    get isPrivate() {
        return this.type === 'private';
    }
    async send(content, options) {
        assertCommandActive();
        this.sentCount += 1;
        const replyOptions = {
            ...(this.replyTo && { replyTo: this.replyTo }),
            ...options,
            sourceUserId: this.userId,
        };
        const result = await withSendSession(this, () => this.type === 'private'
            ? this.bot.sendPrivateMessage(this.userId, content, replyOptions)
            : this.bot.sendMessage(this.channelId, content, replyOptions));
        if (acknowledged(result))
            this.rememberSent(content);
        return sentIds(result);
    }
    sendQueued(content, delay = 0) {
        return enqueueSend(this.bot, this.target, () => this.send(content), delay);
    }
    cancelQueued(delay = 0) {
        cancelSends(this.bot, this.target, delay);
    }
    async sendPrivateMessage(userId, content, options) {
        assertCommandActive();
        this.sentCount += 1;
        const result = await this.bot.sendPrivateMessage(userId, content, options);
        if (acknowledged(result))
            this.rememberSent(content);
        return result;
    }
    async sendMessage(channelId, content, options) {
        assertCommandActive();
        this.sentCount += 1;
        const result = await this.bot.sendMessage(channelId, content, options);
        if (acknowledged(result))
            this.rememberSent(content);
        return result;
    }
    rememberSent(content) {
        const text = sentTextOf(content);
        if (!text)
            return;
        this.sentLog.push({ text: text.slice(0, SENT_TEXT_MAX), at: Date.now() });
        while (this.sentLog.length > SENT_LOG_MAX)
            this.sentLog.shift();
    }
    promptMessage(timeoutMs = 30000, options = {}) {
        if (!this.pipeline)
            throw Error('当前会话没有消息管线');
        return waitForMessage(this.pipeline, this, timeoutMs, options);
    }
    async prompt(timeoutMs = 30000, options = {}) {
        const cancelSend = options.question === undefined ? undefined : new AbortController();
        const signal = cancelSend && options.signal
            ? AbortSignal.any([options.signal, cancelSend.signal])
            : (cancelSend?.signal ?? options.signal);
        const pending = this.promptMessage(timeoutMs, { signal });
        if (options.question !== undefined) {
            try {
                await this.send(options.question);
            }
            catch (error) {
                cancelSend.abort();
                throw error;
            }
        }
        const reply = await pending;
        return options.elements ? (reply?.elements ?? null) : (reply?.content ?? null);
    }
    async execute(text) {
        if (!this.pipeline)
            throw new Error('当前会话没有挂管线，execute 不可用');
        return this.pipeline.execute(this, text);
    }
    withContent(content) {
        return new Session({
            bot: this.bot,
            type: this.type,
            channelId: this.channelId,
            userId: this.userId,
            userName: this.userName,
            replyTo: this.replyTo,
            content,
            guildId: this.guildId,
            pipeline: this.pipeline,
        }, this);
    }
}
export function inboundSession(bot, message, pipeline, quote, authority = 1, grant) {
    const elements = message.elements?.length ? normalize(message.elements) : undefined;
    const content = message.content ?? (elements ? toText(elements) : '');
    const session = new Session({
        ...message,
        bot,
        pipeline,
        authority,
        grant,
        elements,
        content,
        quote,
        userName: message.userName ?? message.userId,
    });
    observeChannel(bot, message.channelId, session.target);
    return session;
}
export function createSystemSession(bot, type, channelId, userId = bot.selfId) {
    return new Session({ bot, type, channelId, userId, content: '' });
}
