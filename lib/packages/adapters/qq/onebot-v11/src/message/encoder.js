import { MessageEncoder } from "../../../../../../src/core/message/element/encoder.js";
import { isElement, } from "../../../../../../src/core/message/element/element.js";
import { needsVoiceResolve, resolveVoice, } from "../../../../../../src/core/message/element/voice-element.js";
import { toOneBot } from "../element.js";
import { OneBotError } from "../client.js";
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchImage } from "../../../../../../src/core/net/index.js";
import { readImageSource } from "../../../../messaging.js";
import { isDefiniteFailure } from "../../../../../../src/core/bot/delivery.js";
import { planPokes, sendPoke } from "./poke.js";
export class OneBotMessageEncoder extends MessageEncoder {
    segments = [];
    imageByPath;
    signal;
    action;
    attachmentError;
    target;
    call;
    sender;
    speak;
    recordFile;
    log;
    constructor(target, call, sender, speak, recordFile, log, imageByPath = true, signal) {
        super();
        this.target = target;
        this.imageByPath = imageByPath;
        this.signal = signal;
        this.call = call;
        this.sender = sender;
        this.speak = speak;
        this.recordFile = recordFile;
        this.log = log;
        this.action = target.group_id !== undefined ? 'send_group_msg' : 'send_private_msg';
    }
    async send(content) {
        if (typeof content === 'string' && !/[<&]/.test(content))
            return this.submit(content.replace(/\[CQ:face(?:,[^\[\]]*)?\]/g, ''));
        if (Array.isArray(content) &&
            content.length &&
            content.every((segment) => !isElement(segment))) {
            for (const segment of content)
                await this.append(segment);
            return this.flush();
        }
        return super.send(content);
    }
    async visit(element) {
        const elements = this.speak && needsVoiceResolve([element])
            ? await resolveVoice([element], this.speak, this.log)
            : [element];
        for (const segment of toOneBot(elements)) {
            try {
                await this.append(segment);
            }
            catch (error) {
                if (segment.type !== 'record')
                    throw error;
                this.warnAttachment(segment, error);
            }
        }
    }
    async append(segment) {
        if (segment.type === 'face')
            return;
        if (segment.type === 'record' && this.recordFile && typeof segment.data.file === 'string') {
            segment = {
                ...segment,
                data: { ...segment.data, file: await this.recordFile(segment.data.file) },
            };
        }
        const remote = typeof segment.data.file === 'string' && /^https?:\/\//i.test(segment.data.file);
        if ((remote && ['image', 'file', 'video', 'record'].includes(segment.type)) ||
            (segment.type === 'image' && !this.imageByPath && localAttachment(segment))) {
            segment = await inlineAttachment(segment, this.signal);
        }
        this.segments.push(segment);
    }
    submit(message) {
        return message.length
            ? this.call(this.action, { ...this.target, message })
            : { ok: false, skipped: true };
    }
    warnAttachment(segment, error) {
        this.attachmentError = error;
        this.log?.warn('附件未发送（' + segment.type + '）：' + error.message);
    }
    async sendBatch(message, retries) {
        const submit = async (parts) => {
            const send = (message) => this.call(this.action, { ...this.target, message }, retries);
            try {
                return await send(parts);
            }
            catch (error) {
                this.signal?.throwIfAborted();
                if (!isDefiniteFailure(error) || !parts.some(localAttachment))
                    throw error;
                let inline;
                try {
                    inline = await Promise.all(parts.map((part) => localAttachment(part) ? inlineAttachment(part, this.signal) : part));
                }
                catch (cause) {
                    if (parts.length > 1 || uploadRejected(error))
                        throw error;
                    throw cause;
                }
                return send(inline);
            }
        };
        try {
            return await submit(message);
        }
        catch (error) {
            if (message.length < 2 || !uploadRejected(error))
                throw error;
            const receipts = [];
            let pending = [];
            for (const segment of message) {
                if (!['image', 'record', 'file', 'video'].includes(segment.type)) {
                    pending.push(segment);
                    continue;
                }
                if (pending.length) {
                    receipts.push(await submit(pending));
                    pending = [];
                }
                try {
                    receipts.push(await submit([segment]));
                }
                catch (cause) {
                    if (!uploadRejected(cause))
                        throw cause;
                    this.warnAttachment(segment, cause);
                }
            }
            if (pending.length)
                receipts.push(await submit(pending));
            if (!receipts.length)
                throw error;
            return receipts.length === 1 ? receipts[0] : receipts;
        }
    }
    async flush() {
        if (!this.segments.length) {
            if (this.attachmentError)
                throw this.attachmentError;
            return { ok: false, skipped: true };
        }
        if (!this.segments.some((segment) => segment.type === 'poke'))
            return this.sendBatch(this.segments);
        const receipts = [];
        for (const step of planPokes(this.action, this.target, this.segments, this.sender)) {
            if (step.action === 'send_poke')
                receipts.push(await sendPoke(step.params, this.call));
            else
                receipts.push(await this.sendBatch(step.params.message, 0));
        }
        return receipts.length === 1 ? receipts[0] : receipts;
    }
}
function localAttachment(segment) {
    const file = segment.data.file;
    return ((segment.type === 'image' || segment.type === 'file') &&
        typeof file === 'string' &&
        (/^file:/i.test(file) || isAbsolute(file)));
}
async function inlineAttachment(segment, signal) {
    const source = String(segment.data.file);
    const path = source.startsWith('file:') ? fileURLToPath(source) : source;
    if (/^(?:\\\\|\/\/)/.test(path))
        throw Error('仅支持本机媒体文件');
    const bytes = segment.type === 'image'
        ? await readImageSource(source, { signal })
        : await fetchImage(path, {
            signal,
            maxBytes: (localAttachment(segment) ? 30 : 50) * 1024 * 1024,
        });
    return { ...segment, data: { ...segment.data, file: 'base64://' + bytes.toString('base64') } };
}
function uploadRejected(cause) {
    return (cause instanceof OneBotError &&
        !cause.transport &&
        !cause.uncertain &&
        cause.outcome === 'rejected' &&
        /upload|highway|上传/i.test(cause.message));
}
