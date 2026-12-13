import { AsyncLocalStorage } from 'node:async_hooks';
import { Bot, BotStateError } from "../../../../../src/core/bot/index.js";
import { MessageEncoder } from "../../../../../src/core/message/element/encoder.js";
import { readImageSource } from "../../../messaging.js";
import { mimeOf } from "../../../../../src/core/message/media/inspect.js";
import { renderQQText } from "./common/render.js";
import { select, } from "../../../../../src/core/message/element/element.js";
const markdownElement = {
    'qq:markdown': {
        description: '用 QQ 原生 Markdown 发送排版消息。',
        body: 'Markdown 正文。',
        example: '<message><qq:markdown>**当前进度**</qq:markdown></message>',
    },
};
function mediaType(type, voiceEnabled) {
    if (type === 'image' || type === 'img')
        return 'image';
    if (type === 'voice' && voiceEnabled)
        return 'voice';
}
export class QQOfficialBot extends Bot {
    platform = 'qq';
    protocol = 'qq-official';
    api;
    voiceData;
    voiceAvailable;
    key;
    log;
    incoming = new AsyncLocalStorage();
    sequences = new Map();
    profile = {};
    self = '';
    state = 'registered';
    reason = '';
    constructor(init) {
        super();
        this.api = init.api;
        if (init.markdownEnabled)
            this.replyElements = markdownElement;
        this.voiceData = init.voiceData;
        this.voiceAvailable = init.voiceAvailable;
        this.self = init.selfId ?? '';
        this.key = init.id ?? 'qq-official-bot';
        this.log = init.log;
    }
    get id() {
        return this.self || this.key;
    }
    get selfId() {
        return this.self;
    }
    get status() {
        return this.state;
    }
    get lastErrorMessage() {
        return this.reason;
    }
    setSelfId(selfId, user) {
        this.self = String(selfId);
        this.profile = { name: user?.username?.trim(), avatar: user?.avatar };
    }
    get user() {
        return { id: this.selfId, ...this.profile };
    }
    async getSelf() {
        const id = this.self;
        if (id && !this.profile.name && this.state === 'online') {
            try {
                const me = await this.api.request('GET', '/users/@me');
                if (this.self === id && me.id === id)
                    this.profile = { name: me.username?.trim(), avatar: me.avatar || this.profile.avatar };
            }
            catch { }
        }
        return this.user;
    }
    markOnline() {
        this.state = 'online';
        this.reason = '';
    }
    markOffline(reason) {
        this.state = 'offline';
        this.reason = reason;
    }
    markError(error) {
        this.state = 'error';
        this.reason = error.message;
    }
    supports(capability) {
        return (capability === 'text' ||
            capability === 'br' ||
            Boolean(mediaType(capability, this.canSendVoice)) ||
            Boolean(this.replyElements && Object.hasOwn(this.replyElements, capability)));
    }
    get canSendVoice() {
        return Boolean(this.voiceData) && (this.voiceAvailable?.() ?? true);
    }
    dispatch(message, deliver) {
        this.incoming.run(message, deliver);
    }
    createMessageEncoder(id, options, direct = false) {
        this.assertOnline('sendMessage');
        const type = direct ? 'private' : 'group';
        const path = '/v2/' + (direct ? 'users' : 'groups') + '/' + encodeURIComponent(id);
        const send = (body) => {
            options?.signal?.throwIfAborted();
            this.assertOnline('sendMessage');
            return this.api.request('POST', path + '/messages', {
                ...body,
                ...this.replyFields(type, id, options),
            });
        };
        const upload = async (type, source) => {
            let data;
            if (type === 'image') {
                const bytes = await readImageSource(source, { signal: options?.signal });
                if (!mimeOf(bytes).startsWith('image/'))
                    throw Error('QQ 图片内容无效');
                data = bytes.toString('base64');
            }
            else {
                data = await this.voiceData(source);
            }
            options?.signal?.throwIfAborted();
            const result = await this.api.request('POST', path + '/files', {
                file_type: type === 'image' ? 1 : 3,
                file_data: data,
                srv_send_msg: false,
            });
            if (!result.file_info)
                throw Error('QQ 富媒体上传未返回 file_info');
            return result.file_info;
        };
        return new QQOfficialMessageEncoder(send, (element) => renderQQText(element, { supports: (cap) => this.supports(cap) }), upload, this.canSendVoice, this.supports('qq:markdown'), this.log);
    }
    async sendPrivateMessage(userId, content, options) {
        return this.createMessageEncoder(userId, options, true).send(content);
    }
    replyFields(type, id, options) {
        const body = {};
        const incoming = this.incoming.getStore();
        const replyTo = options?.replyTo ||
            (incoming?.type === type && incoming.channelId === id ? incoming.messageId : undefined);
        if (replyTo) {
            body.msg_id = replyTo;
            body.msg_seq = (this.sequences.get(replyTo) ?? 0) + 1;
            this.sequences.delete(replyTo);
            this.sequences.set(replyTo, body.msg_seq);
            if (this.sequences.size > 8192)
                this.sequences.delete(this.sequences.keys().next().value);
        }
        return body;
    }
    assertOnline(action) {
        if (this.state !== 'online') {
            this.log?.warn(`官方机器人 ${this.id} 不在线，不能 ${action}`);
            throw new BotStateError(this, action);
        }
    }
}
class QQOfficialMessageEncoder extends MessageEncoder {
    text = '';
    receipts = [];
    attachmentError;
    log;
    submit;
    renderText;
    upload;
    voiceEnabled;
    markdownEnabled;
    constructor(submit, renderText, upload, voiceEnabled, markdownEnabled, log) {
        super();
        this.submit = submit;
        this.renderText = renderText;
        this.upload = upload;
        this.voiceEnabled = voiceEnabled;
        this.markdownEnabled = markdownEnabled;
        this.log = log;
    }
    async visit(element) {
        if (element.type === 'qq:markdown' && this.markdownEnabled) {
            await this.flushText();
            const content = this.renderText(element);
            if (content.trim())
                this.receipts.push(await this.submit({ msg_type: 2, markdown: { content } }));
            return;
        }
        const type = mediaType(element.type, this.voiceEnabled);
        if (type) {
            const source = String(element.attrs.url || element.attrs.file || element.attrs.src || '');
            await this.flushText();
            let file_info;
            try {
                if (!source)
                    throw Error('QQ 富媒体元素缺少文件地址');
                file_info = await this.upload(type, source);
            }
            catch (error) {
                if (type === 'image')
                    throw error;
                this.attachmentError = error;
                this.log?.warn('官方 QQ 语音上传失败：' + error.message);
                return;
            }
            this.receipts.push(await this.submit({ msg_type: 7, media: { file_info } }));
        }
        else if (element.children &&
            select(element.children, (child) => mediaType(child.type, this.voiceEnabled) != null ||
                (this.markdownEnabled && child.type === 'qq:markdown')).length) {
            await this.render(element.children);
        }
        else
            this.text += this.renderText(element);
    }
    async flushText() {
        if (this.text.trim())
            this.receipts.push(await this.submit({ msg_type: 0, content: this.text }));
        this.text = '';
    }
    async flush() {
        await this.flushText();
        if (!this.receipts.length && this.attachmentError)
            throw this.attachmentError;
        if (!this.receipts.length)
            return { ok: false, skipped: true };
        return this.receipts.length === 1 ? this.receipts[0] : this.receipts;
    }
}
