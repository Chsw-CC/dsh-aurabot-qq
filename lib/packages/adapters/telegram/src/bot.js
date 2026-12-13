import { Bot } from "../../../../src/core/bot/index.js";
import { mediaBlob } from "../../messaging.js";
import { h } from "../../../../src/core/message/element/element.js";
import { commandShortcuts } from "./commands.js";
import { displayName, TelegramMessageEncoder, textEntities, } from "./message.js";
const mediaTypes = {
    image: ['sendPhoto', 'photo'],
    img: ['sendPhoto', 'photo'],
    voice: ['sendVoice', 'voice'],
    audio: ['sendAudio', 'audio'],
    video: ['sendVideo', 'video'],
    file: ['sendDocument', 'document'],
    animation: ['sendAnimation', 'animation'],
    sticker: ['sendSticker', 'sticker'],
    video_note: ['sendVideoNote', 'video_note'],
};
const nativeMedia = {
    'telegram:animation': '动图',
    'telegram:sticker': '贴纸',
    'telegram:video_note': '圆形视频',
};
const telegramElements = Object.fromEntries(Object.entries(nativeMedia).map(([tag, label]) => [
    tag,
    {
        description: '使用已有的 Telegram file_id 发送' + label,
        attributes: { id: '该机器人收到的 Telegram file_id' },
        example: '<message><' + tag + ' id="FILE_ID"/></message>',
    },
]));
export class TelegramBot extends Bot {
    platform = 'telegram';
    selfId;
    status = 'online';
    id;
    self;
    api;
    slash;
    constructor(id, self, api, slash = true) {
        super();
        this.id = id;
        this.self = self;
        this.slash = slash;
        this.api = api;
        this.selfId = String(self.id);
    }
    replyElements = telegramElements;
    supports(capability) {
        return (Object.hasOwn(mediaTypes, capability) ||
            Object.hasOwn(this.replyElements, capability) ||
            Object.hasOwn(textEntities, capability) ||
            ['text', 'at', 'quote', 'reaction', 'button', 'br'].includes(capability));
    }
    get user() {
        return { id: this.selfId, isBot: true, name: displayName(this.self), nick: this.self.username };
    }
    async getSelf() {
        return this.user;
    }
    async getUser(id) {
        const chat = await this.api('getChat', { chat_id: id });
        if (chat.type !== 'private')
            throw new Error('此 ID 对应群聊或频道');
        return { id: String(chat.id), name: displayName(chat), nick: chat.username };
    }
    async getChannel(id) {
        const chat = await this.api('getChat', { chat_id: id });
        const direct = chat.type === 'private';
        return {
            id: String(chat.id),
            name: direct ? displayName(chat) : chat.title,
            type: direct ? 'direct' : 'text',
            guildId: direct ? undefined : String(chat.id),
        };
    }
    async getGuild(id) {
        const channel = await this.getChannel(id);
        if (!channel.guildId)
            throw new Error('此 ID 对应私聊');
        return { id: channel.guildId, name: channel.name };
    }
    shortcuts = new Map();
    published = new Map();
    commandName(shortcut) {
        return this.shortcuts.get(shortcut) ?? shortcut;
    }
    async updateCommands(commands, privateNames, groupNames) {
        if (!this.slash)
            return;
        this.shortcuts = commandShortcuts(commands);
        const byName = new Map(commands.map((cmd) => [cmd.name, cmd]));
        const languages = new Set(['', 'zh', 'en']);
        for (const { description } of commands) {
            if (description && typeof description === 'object')
                for (const key of Object.keys(description)) {
                    const language = key.toLowerCase().split(/[-_]/)[0];
                    if (/^[a-z]{2}$/.test(language))
                        languages.add(language);
                }
        }
        for (const type of ['default', 'all_private_chats', 'all_group_chats']) {
            for (const language of languages) {
                const menu = [];
                for (const [command, name] of this.shortcuts) {
                    const inPrivate = !privateNames || privateNames.has(name);
                    const inGroup = !groupNames || groupNames.has(name);
                    if (!(type === 'default'
                        ? inPrivate && inGroup
                        : type === 'all_private_chats'
                            ? inPrivate
                            : inGroup))
                        continue;
                    const desc = byName.get(name).description;
                    const entries = Object.entries(typeof desc === 'object' ? desc : {});
                    const text = typeof desc === 'string'
                        ? desc
                        : entries.find(([k]) => k.toLowerCase().split(/[-_]/)[0] === language)?.[1] ||
                            entries[0]?.[1];
                    const label = command !== name && text ? name + ' · ' + text : text || name;
                    menu.push({ command, description: Array.from(label).slice(0, 256).join('') });
                    if (menu.length === 100)
                        break;
                }
                const key = type + ':' + language, snapshot = JSON.stringify(menu);
                if (this.published.get(key) === snapshot)
                    continue;
                await this.api('setMyCommands', {
                    commands: menu,
                    scope: { type },
                    ...(language && { language_code: language }),
                });
                this.published.set(key, snapshot);
            }
        }
    }
    member(row) {
        return {
            user: {
                id: String(row.user.id),
                name: displayName(row.user),
                nick: row.user.username,
                isBot: row.user.is_bot,
            },
            roles: [row.status],
        };
    }
    async getGuildMember(chat_id, user_id) {
        return this.member(await this.api('getChatMember', { chat_id, user_id: Number(user_id) }));
    }
    async getGuildMemberList(chat_id) {
        const admins = await this.api('getChatAdministrators', { chat_id });
        return { data: admins.map((row) => this.member(row)) };
    }
    async kickGuildMember(chat_id, user_id, permanent = false) {
        await this.api('banChatMember', {
            chat_id,
            user_id: Number(user_id),
            until_date: permanent ? 0 : Math.floor(Date.now() / 1000) + 60,
            revoke_messages: true,
        });
    }
    async handleGuildMemberRequest(request, approve) {
        const [chat_id, user_id] = request.split('@');
        await this.api(approve ? 'approveChatJoinRequest' : 'declineChatJoinRequest', {
            chat_id,
            user_id: Number(user_id),
        });
    }
    createMessageEncoder(channelId, options) {
        return new TelegramMessageEncoder(async (payload) => {
            if (!payload.text.trim())
                return { ok: false, skipped: true };
            const result = await this.api('sendMessage', { chat_id: channelId, ...payload }, options?.timeoutMs);
            return { id: String(result.message_id), channelId: String(result.chat.id) };
        }, options?.replyTo);
    }
    async getFileUrl(_channel, file) {
        return this.api.download(String(file.id));
    }
    async sendMessage(channelId, content, options) {
        function flatten(element) {
            return ['message', 'fragment'].includes(element.type) && element.children
                ? element.children.flatMap(flatten)
                : [element];
        }
        const elements = h.normalize(content).flatMap(flatten);
        if (!elements.some((e) => Object.hasOwn(mediaTypes, typeOf(e))))
            return super.sendMessage(channelId, content, options);
        let pending = [], last;
        let replyTo = options?.replyTo;
        const flush = async () => {
            if (pending.length) {
                last = await super.sendMessage(channelId, pending, { ...options, replyTo });
                replyTo = undefined;
                pending = [];
            }
        };
        async function media(element, field, body, key) {
            const attrs = element.attrs;
            if (Object.hasOwn(nativeMedia, element.type)) {
                const id = String(attrs.id ?? '');
                if (!/^[\w-]+$/.test(id))
                    throw Error(element.type + ' 需要有效的 Telegram file_id');
                return id;
            }
            const src = String(attrs.url || attrs.src || attrs.file || '');
            if (attrs.fileId)
                return String(attrs.fileId);
            if (/^https?:\/\//i.test(src))
                return src;
            if (!src)
                throw Error('Telegram 媒体缺少地址或 fileId');
            const kind = field === 'photo' ? 'image' : field === 'voice' || field === 'audio' ? 'audio' : 'other';
            const blob = await mediaBlob(src, AbortSignal.timeout(options?.timeoutMs || 30000), kind);
            body.set(key, blob, String(attrs.name || field + '.' + (blob.type.split('/')[1] || 'bin')));
            return 'attach://' + key;
        }
        function typeOf(element) {
            if (Object.hasOwn(nativeMedia, element.type))
                return element.type.slice('telegram:'.length);
            const native = String(element.attrs.telegramType || '');
            return Object.hasOwn(mediaTypes, element.type) &&
                ['sticker', 'video_note', 'animation'].includes(native)
                ? native
                : element.type;
        }
        const albumTypes = ['image', 'img', 'video'];
        for (let i = 0; i < elements.length; i++) {
            const element = elements[i];
            if (element.type === 'quote') {
                replyTo ??= String(element.attrs.id);
                continue;
            }
            const type = typeOf(element);
            const method = Object.hasOwn(mediaTypes, type) && mediaTypes[type];
            if (!method) {
                pending.push(element);
                continue;
            }
            const [action, field] = method;
            const group = [element];
            if (albumTypes.includes(type)) {
                while (group.length < 10 &&
                    i + 1 < elements.length &&
                    albumTypes.includes(typeOf(elements[i + 1])))
                    group.push(elements[++i]);
            }
            const body = new FormData();
            body.set('chat_id', channelId);
            let caption;
            if (pending.length) {
                const draft = await new TelegramMessageEncoder(async (p) => p).send(pending);
                if (!['sticker', 'video_note'].includes(field) &&
                    draft.text.length <= 1024 &&
                    (!draft.reply_markup || group.length === 1)) {
                    caption = draft;
                    pending = [];
                }
                else
                    await flush();
            }
            if (replyTo)
                body.set('reply_parameters', JSON.stringify({ message_id: Number(replyTo) }));
            let result;
            if (group.length > 1) {
                const items = [];
                for (const [index, item] of group.entries()) {
                    const type = mediaTypes[item.type][1];
                    items.push({
                        type,
                        media: await media(item, type, body, 'file' + index),
                        ...(!index && caption && { caption: caption.text, caption_entities: caption.entities }),
                    });
                }
                body.set('media', JSON.stringify(items));
                const sent = await this.api('sendMediaGroup', body, options?.timeoutMs);
                result = sent.at(-1);
            }
            else {
                const ref = await media(element, field, body, field);
                if (!body.has(field))
                    body.set(field, ref);
                if (caption) {
                    body.set('caption', caption.text);
                    if (caption.entities.length)
                        body.set('caption_entities', JSON.stringify(caption.entities));
                    if (caption.reply_markup)
                        body.set('reply_markup', JSON.stringify(caption.reply_markup));
                }
                result = await this.api(action, body, options?.timeoutMs);
            }
            last = { id: String(result.message_id), channelId: String(result.chat.id) };
            replyTo = undefined;
        }
        await flush();
        return last;
    }
    sendPrivateMessage(userId, content, options) {
        return this.sendMessage(userId, content, options);
    }
    async deleteMessage(channelId, messageId) {
        await this.api('deleteMessage', { chat_id: channelId, message_id: Number(messageId) });
    }
    async updateMessage(channelId, messageId, content) {
        const { text, entities } = await new TelegramMessageEncoder(async (payload) => payload).send(content);
        if (!text.trim())
            throw new Error('Telegram 编辑后的文本不能为空');
        const edited = await this.api('editMessageText', {
            chat_id: channelId,
            message_id: Number(messageId),
            text,
            entities,
        });
        return {
            channelId,
            id: String(edited.message_id),
            content: edited.text ?? text,
            elements: [h.text(edited.text ?? text)],
            userId: this.selfId,
        };
    }
    async createReaction(channelId, messageId, emoji) {
        await this.api('setMessageReaction', {
            chat_id: channelId,
            message_id: Number(messageId),
            reaction: [{ type: 'emoji', emoji }],
        });
    }
    async deleteReaction(channelId, messageId, _emoji) {
        await this.api('setMessageReaction', {
            chat_id: channelId,
            message_id: Number(messageId),
            reaction: [],
        });
    }
    internal(action, params = {}, options) {
        return this.api(action, params, options?.timeoutMs);
    }
}
