import { createHash, randomUUID } from 'node:crypto';
import { parseResponse, videoComments } from "./comments.js";
import { publishing } from "./publish.js";
import { biliNative } from "./native.js";
const api = 'https://api.bilibili.com';
const im = 'https://api.vc.bilibili.com';
const mix = [
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28,
    14, 39, 12, 38, 41, 13,
];
export async function openAccount(expectedUid, cookie, signal, timeout) {
    const deadline = () => AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
    async function accountJson(url, body, origin = 'https://message.bilibili.com') {
        if (![api, im, 'https://member.bilibili.com'].includes(new URL(url).origin))
            throw Error('无效的哔哩哔哩请求地址');
        const res = await fetch(url, {
            method: body ? 'POST' : 'GET',
            body,
            signal: deadline(),
            redirect: 'error',
            headers: {
                Cookie: cookie,
                Referer: origin + '/',
                Origin: origin,
                ...(typeof body === 'string' && { 'Content-Type': 'application/json' }),
                'User-Agent': 'Mozilla/5.0',
            },
        });
        const retryAfter = Number(res.headers.get('retry-after')) || 0;
        if (!res.ok)
            throw Object.assign(Error('哔哩哔哩 HTTP ' + res.status), { retryAfter });
        return { result: parseResponse(await res.text()), retryAfter };
    }
    async function request(url, body, origin) {
        const { result, retryAfter } = await accountJson(url, body, origin);
        if (result.code !== 0)
            throw Object.assign(Error('哔哩哔哩 API 返回 ' + result.code), {
                apiCode: result.code,
                retryAfter,
            });
        return result.data;
    }
    const nav = () => request(api + '/x/web-interface/nav');
    let info = await nav();
    if (!info.isLogin || String(info.mid) !== String(expectedUid))
        throw Error('扫码账号与登录 UID 不一致，请重新扫码');
    let keyTime = Date.now();
    const uid = String(info.mid);
    const device = randomUUID().toUpperCase();
    const csrf = /(?:^|;\s*)bili_jct=([^;]+)/.exec(cookie)?.[1];
    if (!csrf)
        throw Error('扫码凭据缺少 CSRF，请重新扫码');
    async function sign(values) {
        if (Date.now() - keyTime > 3600000) {
            info = await nav();
            keyTime = Date.now();
        }
        const keys = [info.wbi_img.img_url, info.wbi_img.sub_url]
            .map((url) => new URL(url).pathname.split('/').pop().split('.')[0])
            .join('');
        const params = new URLSearchParams({
            ...values,
            wts: String(Math.floor(Date.now() / 1000)),
        });
        params.sort();
        params.set('w_rid', createHash('md5')
            .update(Array.from(params, ([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v.replace(/[!'()*]/g, ''))).join('&') + mix.map((i) => keys[i]).join(''))
            .digest('hex'));
        return { wts: params.get('wts'), w_rid: params.get('w_rid') };
    }
    async function send(id, type, content) {
        if (!/^\d+$/.test(id))
            throw Error('哔哩哔哩私信需要用户 UID');
        const base = { w_sender_uid: uid, w_receiver_id: id, w_dev_id: device };
        const params = new URLSearchParams({ ...base, ...(await sign(base)) });
        const body = new URLSearchParams({
            build: '0',
            mobi_app: 'web',
            csrf: csrf,
            csrf_token: csrf,
        });
        for (const [k, v] of Object.entries({
            sender_uid: uid,
            receiver_id: id,
            receiver_type: '1',
            msg_type: type,
            msg_status: '0',
            content: typeof content === 'string' ? content : JSON.stringify(content),
            timestamp: params.get('wts'),
            dev_id: device,
            new_face_version: '1',
        }))
            body.set('msg[' + k + ']', v);
        return (await request(im + '/web_im/v1/web_im/send_msg?' + params, body)).msg_key;
    }
    async function upload(blob, biz = 'im') {
        const form = new FormData();
        form.append('file_up', blob, 'image.' + (blob.type.split('/')[1] || 'png'));
        form.append('biz', biz);
        if (biz === 'new_dyn')
            form.append('category', 'daily');
        form.append('csrf', csrf);
        return request(api + '/x/dynamic/feed/draw/upload_bfs', form, biz === 'im' ? undefined : 'https://t.bilibili.com');
    }
    const comments = videoComments(request, csrf, signal);
    return {
        uid,
        signal,
        name: info.uname,
        deadline,
        comments,
        feed(baseline, offset) {
            const params = new URLSearchParams({
                type: 'all',
                platform: 'web',
                timezone_offset: '-480',
                web_location: '333.1365',
                features: 'itemOpusStyle,listOnlyfans,opusBigCover,onlyfansVote,decorationCard,onlyfansAssetsV2,forwardListHidden,ugcDelete',
            });
            if (baseline && baseline !== '0')
                params.set('update_baseline', baseline);
            if (offset)
                params.set('offset', offset);
            return request(api + '/x/polymer/web-dynamic/v1/feed/all?' + params, undefined, 'https://t.bilibili.com');
        },
        ...publishing({
            csrf,
            signal,
            json: async (url, body, origin) => (await accountJson(url, body, origin)).result,
            uploadImage: (blob) => upload(blob, 'new_dyn'),
        }),
        messages: {
            sendText: (id, text) => send(id, '1', { content: text }),
            recall: (id, messageId) => send(id, '5', messageId),
            async sendImage(id, blob) {
                const img = await upload(blob);
                return send(id, '2', {
                    url: img.image_url,
                    width: img.image_width,
                    height: img.image_height,
                    size: img.img_size ?? Math.ceil(blob.size / 1024),
                    original: 1,
                });
            },
            history(id, query = {}) {
                const params = new URLSearchParams({
                    talker_id: id,
                    session_type: '1',
                    size: String(Math.min(100, Math.max(1, query.limit ?? 20))),
                    mobi_app: 'web',
                    build: '0',
                });
                if (query.next)
                    params.set(query.direction === 'after' ? 'begin_seqno' : 'end_seqno', query.next);
                return request(im + '/svr_sync/v1/svr_sync/fetch_session_msgs?' + params);
            },
            newSessions: (since) => request(im + '/session_svr/v1/session_svr/new_sessions?build=0&mobi_app=web&begin_ts=' + since),
            olderSessions: (before) => request(im +
                '/session_svr/v1/session_svr/get_sessions?session_type=1&build=0&mobi_app=web&size=100&end_ts=' +
                before),
        },
        native(options) {
            return biliNative({ ...options, uid, csrf, cookie, signal, deadline, sign });
        },
    };
}
