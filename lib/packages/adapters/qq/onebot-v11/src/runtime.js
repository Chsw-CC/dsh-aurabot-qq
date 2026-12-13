import { isAbsolute } from 'node:path';
import { oneBotAccountId } from "../../../../../src/core/config/state/onebot.js";
import { faceService, stickerService } from "../../../../../src/core/message/media/sticker.js";
import { Schema } from "../../../../../src/core/config/shape/schema.js";
import { qqVoiceData } from "../../voice.js";
import { createOneBotConnection } from "./connection.js";
import { createFaces } from "./face/index.js";
import { stickerSource } from "./stickers.js";
import { createForwardExpansion } from "./message/project.js";
import { voiceSource } from "./voice.js";
import { chatNotice, oneBotNotice } from "./notices.js";
import { inboundOf, isMessageEvent } from "./inbound.js";
import { createWarmup } from "./warmup.js";
import { registerOneBotPanel } from "./panel.js";
export function createNotRainMeowOneBotSchema() {
    return Schema.object({
        selfId: Schema.string()
            .title('机器人 QQ 号')
            .description('填写本机已登录并要注入的机器人 QQ 号，启动时会自动匹配并维护内部 OneBot 连接。'),
        expandForwards: Schema.boolean().default(true).description('展开接收到的合并转发'),
        imageTransport: Schema.union([
            Schema.const('auto').title('自动'),
            Schema.const('path').title('优先发送路径'),
            Schema.const('upload').title('直接上传'),
        ])
            .default('auto')
            .title('本机图片投递方式')
            .description('自动沿用已有设置，默认先发送路径。网关无法读取本机目录时可选择直接上传。'),
    });
}
export function createOneBotSchema(opts) {
    return Schema.object({
        selfId: Schema.string()
            .title('机器人 QQ 号')
            .description(opts?.selfIdHint || '填写后会核对网关当前登录的账号。'),
        wsUrl: Schema.string()
            .default(opts?.wsDefault ?? 'ws://127.0.0.1:3001')
            .description('OneBot WebSocket 地址（正向）'),
        wsToken: Schema.string().role('secret').description('WebSocket 访问令牌'),
        httpEnabled: Schema.boolean().default(false).description('使用 HTTP 接口'),
        httpUrl: Schema.string()
            .default('http://127.0.0.1:3000')
            .visibleWhen('httpEnabled')
            .description('HTTP 接口地址（可选）'),
        httpToken: Schema.string()
            .visibleWhen('httpEnabled')
            .role('secret')
            .description('HTTP 访问令牌'),
        expandForwards: Schema.boolean().default(true).description('展开接收到的合并转发'),
        imageTransport: Schema.union([
            Schema.const('auto').title('自动'),
            Schema.const('path').title('优先发送路径'),
            Schema.const('upload').title('直接上传'),
        ])
            .default('auto')
            .title('本机图片投递方式')
            .description('自动沿用已有设置，默认先发送路径。网关无法读取本机目录时可选择直接上传。'),
    });
}
export function applyOneBotAdapter(ctx, config, options) {
    let connection;
    let daemonUrl = '';
    let released = false;
    const release = () => {
        if (released)
            return;
        released = true;
        options.onRelease?.(ctx);
    };
    options.onAcquire?.(ctx);
    const normalizedConfig = {
        ...config,
        wsUrl: config.wsUrl || '',
        wsToken: config.wsToken || '',
        httpUrl: config.httpEnabled ? config.httpUrl || '' : '',
        httpToken: config.httpEnabled ? config.httpToken || '' : '',
    };
    let activeConfig = normalizedConfig;
    const botId = oneBotAccountId(ctx.instanceId, ctx.root.config.modules?.[options.adapterName]?.legacyOneBotInstances);
    const warmup = createWarmup(() => activeConfig.wsUrl, ctx.logger);
    registerOneBotPanel(ctx, () => activeConfig, () => connection, warmup, () => ({
        mode: options.mode,
        webuiUrl: daemonUrl,
    }));
    if (options.mode === 'external' && !normalizedConfig.wsUrl) {
        release();
        return;
    }
    ctx.setInterval(() => warmup.probe().catch(() => { }), 2000);
    const spec = {
        platform: 'qq',
        events: [
            'message-created',
            'message-deleted',
            'poke',
            'guild-added',
            'guild-removed',
            'guild-member-added',
            'guild-member-removed',
            'guild-member-updated',
            'guild-request',
            'guild-member-request',
            'friend-request',
            'friend-added',
            'like',
        ],
        name: options.adapterName,
        async connect(_, runtime) {
            let sn = 0;
            if (options.prepare) {
                const prepared = await options.prepare(ctx, normalizedConfig, runtime.signal);
                daemonUrl = prepared.daemonUrl || '';
                activeConfig = {
                    ...normalizedConfig,
                    wsUrl: prepared.wsUrl,
                    wsToken: prepared.wsToken,
                };
            }
            else {
                daemonUrl = '';
                activeConfig = normalizedConfig;
            }
            const ready = Promise.withResolvers();
            const conn = createOneBotConnection({
                id: botId,
                expandForwards: activeConfig.expandForwards,
                imageByPath: activeConfig.imageTransport === 'upload'
                    ? false
                    : activeConfig.imageTransport === 'path' ||
                        ctx.root.config.files?.imageByPath !== false,
                recordFile: async (source) => ctx.silk &&
                    (isAbsolute(source) || /^(?:file:|https?:\/\/|base64:\/\/|data:)/i.test(source))
                    ? 'base64://' + (await qqVoiceData(ctx, source))
                    : source,
                endpoint: () => activeConfig,
                expectedAccount: () => activeConfig.selfId || undefined,
                enabled: () => true,
                log: ctx.logger,
                onOnline(bot) {
                    runtime.statusChanged?.();
                    ready.resolve(bot);
                },
                onOffline: (_, reason) => runtime.statusChanged?.(reason),
                onReady: async () => ctx.emit('onebot/ready', ctx.instanceId),
                onState(state, detail) {
                    warmup.state(state, detail);
                    ctx.emit('onebot/connection', ctx.instanceId, state, detail);
                    if (state === 'stopped')
                        ready.reject(new Error(conn.wrongAccount ? '网关登录账号不匹配' : 'OneBot 连接已停止'));
                },
                onEvent(event) {
                    if (isMessageEvent(event))
                        runtime.emitMessage({ ...inboundOf(event), sn: ++sn });
                    else {
                        const raw = event;
                        if (raw.post_type === 'notice' && raw.notice_type === 'bot_offline')
                            ctx.logger.warn(`QQ 账号离线${raw.tag ? '（' + String(raw.tag).slice(0, 100) + '）' : ''}${raw.message ? '：' + String(raw.message).slice(0, 300) : ''}`);
                        const notice = oneBotNotice(event, ++sn);
                        if (notice)
                            runtime.emitEvent?.(notice.type, notice);
                        const chat = chatNotice(event);
                        if (chat)
                            runtime.emitEvent?.('chat-notice', chat.action === 'poke'
                                ? {
                                    ...chat,
                                    resourceEvent: {
                                        name: 'poke',
                                        data: {
                                            ...chat,
                                            user: { id: chat.userId },
                                            channel: {
                                                id: chat.channelId,
                                                type: chat.type === 'private' ? 1 : 0,
                                            },
                                        },
                                    },
                                }
                                : chat);
                        runtime.emitEvent?.('onebot', event);
                    }
                },
            });
            connection = conn;
            const expand = conn.bot.expandForwards;
            if (normalizedConfig.expandForwards !== false)
                ctx.on('before-parse', async (draft) => {
                    if (draft.platform !== 'qq' ||
                        draft.botId !== botId ||
                        !ctx.root.config.enabled ||
                        ctx.root.config.debug ||
                        !ctx.chat.canReadMedia(ctx.bots.get(botId, 'qq'), draft))
                        return;
                    draft.elements = await expand(draft.elements, draft.messageId);
                });
            ctx.provide(stickerService('qq', botId), stickerSource(conn));
            ctx.provide(faceService('qq', botId), createFaces({ bot: () => conn.bot, log: ctx.logger }));
            ctx.provide('forward-source/' + JSON.stringify(['qq', botId]), {
                async read(id, messageId) {
                    const [forward] = await createForwardExpansion(conn.bot, true)([{ type: 'forward', attrs: { id }, children: [] }], messageId);
                    return forward?.children?.[0]?.children?.find((el) => el.type === 'text')?.attrs.content;
                },
            });
            ctx.provide('voice-source/' + JSON.stringify(['qq', botId]), {
                open: voiceSource(conn.bot),
            });
            const cancel = () => {
                conn.client.stop();
                ready.reject(new Error('OneBot 连接已停止'));
            };
            runtime.signal?.throwIfAborted();
            runtime.signal?.addEventListener('abort', cancel, { once: true });
            try {
                conn.client.start();
                return await ready.promise;
            }
            catch (error) {
                cancel();
                throw error;
            }
            finally {
                runtime.signal?.removeEventListener('abort', cancel);
            }
        },
        async disconnect() {
            connection?.client.stop();
            release();
        },
    };
    const ready = ctx.adapter(spec, normalizedConfig).catch((error) => {
        if (error?.name !== 'AbortError')
            ctx.logger.warn('OneBot 连接结束', error.message);
    });
    ctx.on('dispose', () => {
        connection?.client.stop();
        release();
    });
    return { ready };
}
