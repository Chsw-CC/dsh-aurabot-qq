import { createHash } from 'node:crypto';
import { MessagingBot, mediaBlob, fallback } from "../../messaging.js";
import { audioVideo } from "./audio.js";
import { Internal } from "./protocol/internal.js";
import { parameters } from "./protocol/arguments.js";
import { yunhuEmojiMap } from "./protocol/emoji.js";
import { h } from "../../../../src/core/message/element/element.js";
export const qualified = (id) => (/^(private|group):/.test(id) ? id : 'group:' + id);
export const defaultMediaProxy = 'https://yunhu.zhyxulei.top/';
export function yunhuElements(message, proxy) {
    const c = message.content || {};
    const result = [];
    const mentions = c.at ?? message.at;
    const ids = Array.isArray(mentions) ? mentions.filter((id) => id !== 'all') : [];
    const names = new Map();
    const text = String(c.text || '').replace(/\[\.[^\]]+\]/g, (s) => yunhuEmojiMap.get(s) ?? s);
    let i = 0;
    for (const match of text.matchAll(/@([^@\u200b\u2066-\u2069]+)[\u200b\u2066-\u2069]/g)) {
        if (match.index > i)
            result.push(h.text(text.slice(i, match.index)));
        const name = match[1].trim();
        if (!names.has(name))
            names.set(name, ids[names.size]);
        result.push(names.get(name) ? h.at(names.get(name), name) : h.text('@' + name));
        i = match.index + match[0].length;
    }
    if (i < text.length)
        result.push(h.text(text.slice(i).replace(/[\u200b\u2066-\u2069]/g, '')));
    if (c.imageUrl || c.imageName || c.imageKey) {
        const url = c.imageUrl || c.imageName;
        result.push(h.image(url ? proxy(url, 'image') : '', c.imageKey ? { yunhuImageKey: c.imageKey } : {}));
    }
    if (c.audioUrl)
        result.push(h.voice(proxy(c.audioUrl, 'audio')));
    if (c.videoUrl)
        result.push(h.video(proxy(c.videoUrl, 'video')));
    if (c.fileUrl || c.fileKey)
        result.push(h.file(proxy(c.fileUrl || c.fileKey, 'file'), c.fileName));
    if (c.formJson)
        result.push(h.text(JSON.stringify(c.formJson)));
    return result;
}
export class YunhuBot extends MessagingBot {
    replyElements = {
        'yunhu:markdown': {
            description: '发送云湖 Markdown',
            body: 'Markdown 正文',
            example: '<message><yunhu:markdown>**你好**</yunhu:markdown></message>',
        },
        'yunhu:html': {
            description: '发送云湖 HTML',
            body: '转义后的 HTML 源码',
            example: '<message><yunhu:html>&lt;b&gt;你好&lt;/b&gt;</yunhu:html></message>',
        },
        'yunhu:a2ui': {
            description: '发送云湖 A2UI 卡片',
            body: '每行一个 JSON 对象',
            example: '<message><yunhu:a2ui>{"deleteSurface":{"surfaceId":"card"}}</yunhu:a2ui></message>',
        },
    };
    native;
    async internal(action, params = {}) {
        if (!Object.hasOwn(parameters, action))
            throw Error('未知的云湖 API ' + action);
        return this.native[action](...parameters[action].map((name) => name === 'payload' ? (params[name] ?? params) : params[name]));
    }
    getUser(id) {
        return this.native.getUser(id);
    }
    getGuild(id) {
        return this.native.getGuild(id);
    }
    async getGuildMember(id, user) {
        const member = await this.native.getGuildMember(id, user);
        return { ...member, user: member };
    }
    async getGuildPage(next) {
        return this.native.getBotGroups(Number(next) || 1, 100);
    }
    async getGuildList() {
        return (await this.getGuildPage()).data;
    }
    async getGuildMemberList(id, next) {
        const { list, page, size, total } = (await this.native.getGuildMembers(id, Number(next) || 1, 100)).data;
        return {
            data: list.map((m) => ({
                user: { id: m.userId, name: m.groupNickname || m.nickname, avatar: m.avatarUrl },
                nick: m.groupNickname,
                roles: [m.userLevel].filter(Boolean),
            })),
            next: page * size < total ? String(page + 1) : undefined,
        };
    }
    async createDirectChannel(user) {
        return { id: 'private:' + user, type: 'direct' };
    }
    async updateMessage(id, messageId, content) {
        const [type, recvId] = qualified(id).split(':');
        const text = h.normalize(content).map(fallback).join('');
        await this.native.editMessage({
            msgId: messageId,
            recvId,
            recvType: type === 'private' ? 'user' : 'group',
            contentType: 'text',
            content: { text },
        });
        return {
            id: messageId,
            channelId: id,
            content: text,
            elements: [h.text(text)],
            userId: this.selfId,
        };
    }
    async getMessageList(id, query = {}) {
        const limit = Math.max(1, Math.min(query.limit ?? 20, 100));
        const channel = query.address === 'user' ? 'private:' + id.replace(/^private:/, '') : qualified(id);
        const after = query.direction === 'after' ? limit : query.direction === 'around' ? Math.floor(limit / 2) : 0;
        const response = await this.native.getMessageList(channel, query.next, {
            before: limit - after,
            after,
        });
        const rows = await Promise.all((response.data?.list || []).map(async (row) => {
            const m = await this.native.toUniversalMessage(row);
            return {
                id: m.id,
                channelId: id,
                content: m.content,
                userId: m.user.id,
                userName: m.user.name,
                createdAt: m.timestamp,
            };
        }));
        return rows.sort((a, b) => query.order === 'asc' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt);
    }
    async kickGuildMember(guild, user) {
        await this.native.kickGuildMember(guild, user);
    }
    async muteGuildMember(guild, user, ms) {
        await this.native.muteGuildMember(guild, user, ms);
    }
    async setGuildMemberRole(guild, user, role) {
        await this.native.setGuildMemberRole(guild, user, role);
    }
    async unsetGuildMemberRole(guild, user, role) {
        await this.native.unsetGuildMemberRole(guild, user, role);
    }
    async getChannel(id) {
        if (id.startsWith('private:'))
            return { id, type: 'direct' };
        const guild = await this.getGuild(id.replace(/^group:/, ''));
        return { id, name: guild.name, type: 'text' };
    }
    async deleteMessage(id, msg) {
        await this.native.deleteMessage(qualified(id), msg);
    }
    async getMessage(id, messageId) {
        const m = await this.native.getMessage(qualified(id), messageId);
        if (!m)
            throw Error('未找到云湖消息');
        return {
            id: messageId,
            channelId: id,
            content: m.content,
            userId: m.user.id,
            userName: m.user.name,
            createdAt: m.timestamp,
        };
    }
}
export function nativeClient(bot, cfg, deadline, runtime) {
    const bases = {
        image: cfg.resourceEndpoint,
        audio: cfg.resourceAudioEndpoint,
        video: cfg.resourceVideoEndpoint,
        file: cfg.resourceFileEndpoint,
    };
    function proxy(path, kind) {
        const url = new URL(path, bases[kind]);
        if (!['http:', 'https:'].includes(url.protocol))
            throw Error('无效的云湖资源地址');
        if (!cfg.externalMediaProxyBaseUrl)
            return url.href;
        const proxy = new URL(cfg.externalMediaProxyBaseUrl);
        proxy.searchParams.set('url', url.href);
        return proxy.href;
    }
    async function request(base, path, body, query) {
        const url = new URL(base.replace(/\/$/, '') + '/' + path.replace(/^\//, ''));
        for (const [key, value] of Object.entries(query || {}))
            if (value != null)
                url.searchParams.set(key, String(value));
        const form = body instanceof FormData;
        const res = await fetch(url, {
            method: body ? 'POST' : 'GET',
            redirect: 'error',
            signal: deadline(),
            headers: form || !body ? {} : { 'content-type': 'application/json' },
            body: form ? body : JSON.stringify(body),
        });
        const response = (await res.json());
        if (!res.ok || response.code !== 1)
            throw Error('云湖 ' + url.pathname + ' 请求失败 (' + (response.code ?? res.status) + ')');
        return response;
    }
    function uploader(kind) {
        async function uploadGetKey(src, filename) {
            if (kind === 'audio' && typeof src === 'string' && /^https?:\/\//i.test(src))
                return { key: '', url: src, fileName: filename };
            let blob = Buffer.isBuffer(src)
                ? new Blob([Uint8Array.from(src)])
                : src instanceof Blob
                    ? src
                    : await mediaBlob(src, deadline(), kind === 'image' || kind === 'audio' ? kind : 'other');
            if (kind === 'audio')
                blob = await audioVideo(blob, cfg.audioBackgroundColor, deadline());
            const field = kind === 'audio' ? 'video' : kind;
            const ext = blob.type.split('/')[1]?.replace(/[^\w]/g, '') || 'bin';
            const fileName = kind === 'audio' ? 'audio.mp4' : filename || 'media.' + ext;
            const form = new FormData();
            form.set(field, blob, fileName);
            const result = await request(cfg.endpoint, field + '/upload', form, { token: cfg.token });
            const key = result.data[field + 'Key'];
            if (!key)
                throw Error('云湖上传响应缺少资源 Key');
            const hash = createHash('md5')
                .update(Buffer.from(await blob.arrayBuffer()))
                .digest('hex');
            return {
                key,
                url: result.data.url ||
                    new URL(hash + '.' + (fileName.split('.').pop() || ext), bases[field]).href,
                fileName,
            };
        }
        return { uploadGetKey, upload: async (src, name) => (await uploadGetKey(src, name)).url };
    }
    const http = {
        get: (p, o) => request(cfg.endpoint, p, undefined, o?.params),
        getWeb: (p, o) => request(cfg.endpointweb || 'https://chat-web-go.jwzhd.com/v1', p, undefined, o?.params),
        post: (p, data, options) => request(cfg.endpoint, p, data, options?.params),
    };
    const native = new Internal(cfg.token, cfg.endpoint, {
        config: cfg,
        selfId: bot.selfId,
        user: bot.user,
        http,
        deadline,
        proxy,
        uploader,
        decode: (msg) => yunhuElements(msg, proxy)
            .map((el) => el.attrs.content || el.attrs.url || '')
            .join(''),
        session: () => ({ event: {} }),
        dispatch: (session) => runtime.emitEvent?.(session.type, {
            ...session.event,
            guild: { id: session.guildId },
            user: { id: session.userId },
        }),
        logInfo() { },
        loggerError: (message) => runtime.log?.(message),
    });
    return { native, proxy, uploader };
}
