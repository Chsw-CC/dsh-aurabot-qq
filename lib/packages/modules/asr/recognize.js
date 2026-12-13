import { fileURLToPath } from 'node:url';
import { archiveAudio, pcmAudio } from "../../../src/core/message/media/audio-input.js";
import { asrSettings, transcribeAudio } from "./cloud.js";
export function createRecognizer(ctx, media) {
    const speech = () => ctx.harness.get('speechToText');
    const active = () => ctx.scope.isActive && ctx.config.enabled !== false && ctx.root.config.voice.asr !== false;
    async function recognize(input, localOnly = false, current = active) {
        if (!current())
            throw Error('语音识别已关闭');
        const voice = ctx.root.config.voice;
        let url, bytes;
        try {
            bytes = await input.read();
            if (!current())
                return { text: '' };
            url = await archiveAudio(bytes, media);
        }
        catch (error) {
            ctx.logger.debug('未取得语音文件', error.message);
        }
        let converted;
        const wav = () => (converted ??=
            bytes && url
                ? ctx.scope.run((signal) => pcmAudio(bytes, ctx.root.config.local.ffmpegPath, signal))
                : Promise.reject(Error('没有音频')));
        const local = ctx.get('local-scripts');
        const cloud = asrSettings(voice) &&
            (() => wav().then((audio) => ctx.scope.run((signal) => transcribeAudio(audio, voice, ctx.logger, { signal }))));
        const platform = input.platformText;
        const providers = [
            local?.active('asr') &&
                (async () => {
                    const file = fileURLToPath(await archiveAudio(await wav(), media));
                    const r = await local.call('asr', { file });
                    return typeof r === 'string' ? r : r?.text;
                }),
            ...(voice.asrApi?.prefer === 'cloud' ? [cloud, platform] : [platform, cloud]),
            async () => {
                const stt = speech();
                if (!stt?.resolve || !stt.transcribe)
                    return '';
                const snap = stt.snapshot?.();
                const provider = snap?.providers?.find((p) => p.id === snap.selection?.providerId);
                if (provider?.preparation && !['ready', 'standby'].includes(provider.preparation.phase)) {
                    Promise.resolve(stt.prepare?.(provider.id)).catch((error) => ctx.logger.debug('准备语音模型失败', error.message));
                    return '';
                }
                const audio = new Uint8Array(await wav());
                const value = await ctx.scope.run((signal) => stt.transcribe(stt.resolve({ audio }), signal), AbortSignal.timeout(60000));
                return typeof value === 'string' ? value : value?.text || value?.transcript;
            },
        ];
        for (const run of local?.active('asr')
            ? providers.slice(0, 1)
            : localOnly
                ? providers.slice(-1)
                : providers) {
            if (!current())
                break;
            if (!run)
                continue;
            try {
                const text = String((await run()) || '').trim();
                if (text && current())
                    return { url, text };
            }
            catch (error) {
                ctx.logger.debug('本次语音识别未成功', error.message);
            }
        }
        return { url, text: '' };
    }
    return { recognize, active };
}
