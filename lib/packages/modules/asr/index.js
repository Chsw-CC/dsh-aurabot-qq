import { readFileSync } from 'node:fs';
import { resolve as probePath } from 'node:path';
import { ROOT } from "../../../src/core/support/util/root.js";
import { isSandboxAccount } from "../../../src/core/config/owners.js";
import { Schema } from "../../../src/core/config/shape/schema.js";
import { h } from "../../../src/core/module/public-api.js";
import { dataDir } from "../../../src/core/store/index.js";
import { readAudio } from "../../../src/core/message/media/audio-input.js";
import { asrConfigured, transcribeAudio } from "./cloud.js";
import { createRecognizer } from "./recognize.js";
export const name = '语音识别';
export const usage = '开启语音转写后，收到的语音消息会交给识别服务处理。可直接在下方配置云端或本地识别接口并测试。';
export const config = Schema.object({
    enabled: Schema.boolean().default(true).description('转写收到的语音消息'),
    registerCommands: Schema.boolean().default(false).title('注册 /asr 语音识别指令'),
});
export function apply(ctx) {
    const media = dataDir('media');
    const service = createRecognizer(ctx, media);
    const resolve = (platform, botId, el, messageId) => {
        const source = ctx.get('voice-source/' + JSON.stringify([platform, botId]));
        return (source?.open(el, messageId) ?? {
            read: () => readAudio(String(el.attrs.url || el.attrs.src || ''), media),
        });
    };
    const asr = {
        ...service,
        resolve,
        configured: asrConfigured,
        cloud: (wav, voice) => ctx.scope.run((signal) => transcribeAudio(wav, voice, ctx.logger, { signal })),
    };
    ctx.provide('asr', asr);
    ctx.on('before-parse', async (draft) => {
        if (!service.active() ||
            (!ctx.root.config.enabled && !isSandboxAccount(draft.platform, draft.botId)) ||
            ctx.root.config.debug)
            return;
        const bot = ctx.bots.get(draft.botId, draft.platform);
        if (!bot || bot.selfId === draft.userId || !ctx.chat.canReadMedia(bot, draft))
            return;
        const self = bot.selfId;
        const current = () => service.active() &&
            ctx.bots.get(draft.botId, draft.platform) === bot &&
            bot.selfId === self &&
            (ctx.root.config.enabled || isSandboxAccount(draft.platform, draft.botId)) &&
            !ctx.root.config.debug &&
            ctx.chat.canReadMedia(bot, draft);
        for (const el of draft.elements) {
            if (el.type !== 'voice' || !current())
                continue;
            const input = resolve(draft.platform, draft.botId, el, draft.messageId);
            const result = await service.recognize(input, false, current);
            if (!current())
                return;
            if (result.url)
                el.attrs.url = result.url;
            el.children = [
                h('translateVoice', {}, [h.text(result.text || '[语音未能识别，内容可能有误]')]),
            ];
        }
    });
    if (ctx.config.registerCommands) {
        ctx
            .command('asr')
            .alias('语音转文字')
            .description('识别接下来发送的一条语音')
            .action(async ({ session }) => {
            if (!service.active())
                return session.send('请先开启语音识别。');
            await session.send('请在一分钟内发送一条语音。');
            const reply = await session.promptMessage(60000, {
                accept: (message) => message.elements.some((el) => el.type === 'voice'),
            });
            if (!reply)
                return;
            const voice = reply.elements.find((el) => el.type === 'voice');
            const transcript = voice?.children
                .find((el) => el.type === 'translateVoice')
                ?.children.filter((el) => el.type === 'text')
                .map((el) => el.attrs.content)
                .join('');
            await reply.send(transcript && !transcript.startsWith('[语音未能识别')
                ? '你是不是在说“' + transcript + '”？'
                : '这条语音没有识别出文字。');
        });
    }
    return {
        ...asr,
        checkService: service.active,
        async testService() {
            const result = await service.recognize({
                read: async () => readFileSync(probePath(ROOT, 'data/assets/service-probe.wav')),
            });
            if (!result.text.trim())
                throw Error('测试语音没有得到转写文本。');
        },
    };
}
