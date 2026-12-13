import { roomKey } from "../../../../src/core/bot/room.js";
import { textElements } from "../format/prompt-message.js";
import { h } from "../../../../src/core/module/public-api.js";
import { toText } from "../../../../src/core/message/element/element.js";
export const isSticker = (el) => el.type === 'image' && (el.attrs.sticker === true || el.attrs.sticker === 'true');
export function cardText(raw) {
    try {
        const card = typeof raw === 'string' ? JSON.parse(raw) : raw;
        const meta = card?.meta || {};
        if (card?.app === 'com.tencent.map' && meta.Location) {
            const parts = [meta.Location.title, meta.Location.address]
                .filter((x) => typeof x === 'string' && x.trim())
                .map((x) => x.trim());
            return `[位置${parts.length ? '：' + parts.join(' ') : ''}]`;
        }
        if (card?.app === 'com.tencent.contact.lua' && meta.contact) {
            const id = String(meta.contact.id ?? '').trim();
            return `[联系人${id ? '：' + id : ''}]`;
        }
        const item = meta.detail_1 || meta.news || meta.music || Object.values(meta)[0] || {};
        const title = String(item.desc || item.title || card.prompt || '').trim();
        const url = String(item.qqdocurl || item.jumpUrl || item.url || '').split('?')[0];
        const from = String(item.title && item.desc ? item.title : item.tag || '').trim();
        if (!title && !url)
            return '[卡片消息]';
        return `[分享卡片${from ? '（' + from + '）' : ''}：${title}${url ? ' ' + url : ''}]`;
    }
    catch {
        return '[卡片消息]';
    }
}
export function parseInbound(input, faceName = () => undefined) {
    const self = String(input.bot.selfId || '');
    const kind = input.type === 'private' ? 'private' : 'group';
    const userId = String(input.userId);
    const groupId = kind === 'group' ? String(input.channelId) : '';
    const texts = [];
    const mentions = new Map();
    const allAt = new Set();
    const out = {
        kind,
        userId,
        groupId,
        channelId: input.channelId,
        platform: input.bot.platform,
        botId: input.bot.id,
        chatId: roomKey({
            platform: input.bot.platform,
            botId: input.bot.id,
            type: input.type,
            id: kind === 'group' ? groupId : userId,
        }),
        nickname: String(input.userName || userId),
        messageId: String(input.messageId ?? ''),
        body: [],
        text: '',
        wakeText: '',
        mentioned: false,
        atOthers: false,
        atTargets: [],
        quote: input.quote,
        replyId: input.quote?.id || '',
        media: [],
        images: [],
        stickers: [],
        records: [],
        files: [],
    };
    const caption = [];
    let hasForward = false;
    const walk = (elements, inForward = false) => {
        for (const el of elements) {
            const attrs = el.attrs || {};
            switch (el.type) {
                case 'text':
                case 'br': {
                    const part = el.type === 'br' ? '\n' : String(attrs.content ?? '');
                    texts.push(part);
                    if (!inForward)
                        caption.push(part);
                    break;
                }
                case 'at': {
                    const id = String(attrs.id ?? '');
                    mentions.set(texts.length, h('at', {
                        id: id || undefined,
                        name: attrs.name || undefined,
                        type: attrs.type || undefined,
                    }));
                    if (id === 'all' || attrs.type === 'all') {
                        allAt.add(texts.length);
                        texts.push('@全体成员 ');
                    }
                    else if (self && id === self) {
                        out.mentioned = true;
                        texts.push('');
                    }
                    else {
                        out.atOthers = true;
                        out.atTargets.push({ id, name: String(attrs.name || id) });
                        texts.push(`@${attrs.name || id} `);
                    }
                    break;
                }
                case 'quote':
                    out.replyId ||= String(attrs.id ?? '');
                    break;
                case 'face': {
                    const id = String(attrs.id ?? '');
                    const name = faceName(id);
                    const label = id === '358'
                        ? '骰子'
                        : id === '359'
                            ? '猜拳'
                            : name || String(attrs.name || '') || '表情';
                    texts.push(attrs.resultId != null && String(attrs.resultId) !== ''
                        ? `[${label}：${attrs.resultId}]`
                        : `[${label}]`);
                    break;
                }
                case 'image':
                    out.media.push(el);
                    if (isSticker(el)) {
                        out.stickers.push(el);
                        texts.push(String(attrs.alt || '[表情包]'));
                    }
                    else {
                        out.images.push(el);
                        texts.push('[图片]');
                    }
                    break;
                case 'voice': {
                    const heard = el.children?.find((child) => child.type === 'translateVoice');
                    if (heard)
                        texts.push('[语音] ' + toText(heard));
                    else
                        out.records.push(el);
                    break;
                }
                case 'video':
                    texts.push(attrs.title || attrs.name ? `[视频 ${attrs.title || attrs.name}]` : '[视频]');
                    break;
                case 'file': {
                    const name = String(attrs.name || attrs.title || attrs.file || '');
                    texts.push(`[文件 ${name}]`);
                    if (inForward)
                        break;
                    out.files.push({
                        name,
                        size: Number(attrs.size ?? attrs.file_size) || 0,
                        id: String(attrs.id || attrs.fileId || attrs.file_id || ''),
                        url: String(attrs.url || ''),
                        hash: String(attrs.file_hash || ''),
                        busid: Number(attrs.busid) || 0,
                    });
                    break;
                }
                case 'flash_file':
                    texts.push(attrs.title ? `[闪传文件：${attrs.title}]` : '[闪传文件]');
                    break;
                case 'json':
                    texts.push(cardText(attrs.data));
                    break;
                case 'xml':
                    texts.push('[卡片消息]');
                    break;
                case 'onebot:poke':
                    texts.push('[戳一戳]');
                    break;
                case 'forward':
                    hasForward = true;
                    if (el.children?.length)
                        walk(el.children.flatMap((child) => child.type === 'message' ? (child.children ?? []) : [child]), true);
                    else {
                        const id = String(attrs.id ?? attrs.res_id ?? attrs.forward_id ?? '');
                        texts.push(id ? '[合并转发]（ID ' + id + '）' : '[合并转发]');
                    }
                    break;
                default:
                    if (el.children?.length)
                        walk(el.children, inForward);
            }
        }
    };
    walk(input.elements || []);
    const tidy = (list) => list.join('').replace(/\s+\n/g, '\n').trim();
    out.body = texts.flatMap((s, i) => (mentions.has(i) ? [mentions.get(i)] : textElements(s)));
    if (hasForward)
        out.forwardCaption = tidy(caption);
    out.text = tidy(texts);
    out.wakeText = allAt.size ? tidy(texts.filter((_, index) => !allAt.has(index))) : out.text;
    return out;
}
