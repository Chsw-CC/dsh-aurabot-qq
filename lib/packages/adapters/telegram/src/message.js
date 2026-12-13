import { MessageEncoder } from "../../../../src/core/message/element/encoder.js";
import { h } from "../../../../src/core/message/element/element.js";
export const displayName = (user) => [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || String(user.id);
export function attachmentOf(message) {
    const entries = [
        ['image', message.photo?.at(-1), 'image/jpeg'],
        ['voice', message.voice, 'audio/ogg'],
        ['audio', message.audio, 'audio/mpeg'],
        ['video', message.video ?? message.video_note ?? message.animation, 'video/mp4'],
        [
            message.sticker?.is_video ? 'video' : message.sticker?.is_animated ? 'file' : 'image',
            message.sticker,
            message.sticker?.is_video
                ? 'video/webm'
                : message.sticker?.is_animated
                    ? 'application/x-tgsticker'
                    : 'image/webp',
        ],
        ['file', message.document, 'application/octet-stream'],
    ];
    return entries.find(([, media]) => media?.file_id);
}
export function inbound(message, sn, self, mediaUrl, commandName) {
    const sender = message.sender_chat || message.from;
    if (!sender || sender.is_bot || sender.id === self.id)
        return;
    const input = message.text ?? message.caption ?? '';
    const entities = message.entities ?? message.caption_entities ?? [];
    const elements = [];
    if (message.reply_to_message) {
        elements.push(h.quote(message.reply_to_message.message_id));
        if (message.reply_to_message.from?.id === self.id)
            elements.push(h.at(self.id, self.username));
    }
    let cursor = 0;
    for (const entity of entities) {
        if (entity.offset < cursor || entity.offset + entity.length > input.length)
            continue;
        const value = input.slice(entity.offset, entity.offset + entity.length);
        let result;
        if (entity.type === 'text_mention' && entity.user)
            result = [h.at(entity.user.id, displayName(entity.user))];
        if (entity.type === 'mention' &&
            self.username &&
            value.toLowerCase() === '@' + self.username.toLowerCase())
            result = [h.at(self.id, self.username)];
        if (entity.type === 'bot_command' && entity.offset === 0) {
            const [cmd, handle] = value.split('@');
            if (handle && handle.toLowerCase() !== self.username?.toLowerCase())
                return;
            const shortcut = cmd.slice(1);
            result = [h.text('/' + (commandName?.(shortcut) ?? shortcut))];
            if (handle)
                result.unshift(h.at(self.id, self.username));
        }
        if (!result)
            continue;
        if (entity.offset > cursor)
            elements.push(h.text(input.slice(cursor, entity.offset)));
        elements.push(...result);
        cursor = entity.offset + entity.length;
    }
    if (cursor < input.length)
        elements.push(h.text(input.slice(cursor)));
    const attachment = attachmentOf(message);
    if (attachment) {
        const [kind, media] = attachment;
        const telegramType = message.sticker
            ? 'sticker'
            : message.video_note
                ? 'video_note'
                : message.animation
                    ? 'animation'
                    : undefined;
        elements.push(h(kind, {
            fileId: media.file_id,
            name: media.file_name,
            ...(kind === 'image' && message.sticker && { sticker: true }),
            ...(telegramType && { telegramType }),
            ...(mediaUrl && { url: mediaUrl }),
        }));
    }
    if (!elements.length)
        return;
    const direct = message.chat.type === 'private';
    return {
        type: direct ? 'private' : 'group',
        channelId: String(message.chat.id),
        guildId: direct ? undefined : String(message.chat.id),
        userId: String(sender.id),
        userName: message.sender_chat?.title || displayName(sender),
        messageId: String(message.message_id),
        sn,
        timestamp: message.date * 1000,
        elements,
        raw: message,
    };
}
export const textEntities = {
    b: 'bold',
    strong: 'bold',
    i: 'italic',
    em: 'italic',
    u: 'underline',
    s: 'strikethrough',
    code: 'code',
    pre: 'pre',
    spl: 'spoiler',
    a: 'text_link',
};
export class TelegramMessageEncoder extends MessageEncoder {
    buttons = [];
    text = '';
    entities = [];
    replyTo;
    submit;
    constructor(submit, replyTo) {
        super();
        this.submit = submit;
        this.replyTo = replyTo;
    }
    async visit({ type, attrs, children }) {
        if (type === 'quote')
            this.replyTo ??= String(attrs.id);
        else if (type === 'text')
            this.text += String(attrs.content ?? '');
        else if (type === 'button') {
            const label = children?.map((e) => String(e.attrs.content || '')).join('') ||
                String(attrs.text || attrs.id || '确认');
            this.buttons.push(attrs.href
                ? { text: label, url: String(attrs.href) }
                : { text: label, callback_data: String(attrs.id || attrs.text || label) });
            if (!this.text.trim())
                this.text += label;
        }
        else if (type === 'br')
            this.text += '\n';
        else if (type === 'at') {
            const label = '@' + (attrs.name || attrs.id);
            if (/^\d+$/.test(String(attrs.id)))
                this.entities.push({
                    type: 'text_link',
                    offset: this.text.length,
                    length: label.length,
                    url: 'tg://user?id=' + attrs.id,
                });
            this.text += label;
        }
        else if (children) {
            const offset = this.text.length;
            await this.render(children);
            const length = this.text.length - offset;
            if (length && Object.hasOwn(textEntities, type) && (type !== 'a' || attrs.href)) {
                this.entities.push({
                    type: textEntities[type],
                    offset,
                    length,
                    ...(type === 'a' && { url: String(attrs.href) }),
                });
            }
        }
    }
    flush() {
        if ([...this.text].length > 4096)
            throw new Error('Telegram 文本消息超过 4096 个字符');
        return this.submit({
            text: this.text,
            entities: this.entities,
            ...(this.buttons.length && { reply_markup: { inline_keyboard: [this.buttons] } }),
            ...(this.replyTo ? { reply_parameters: { message_id: Number(this.replyTo) } } : {}),
        });
    }
}
