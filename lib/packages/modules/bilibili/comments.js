import { DeliveryError } from "../../../src/core/bot/delivery.js";
const api = 'https://api.bilibili.com';
export const video = /^BV[0-9A-Za-z]{10}$/;
export const id = (value) => (/^[1-9]\d*$/.test(String(value ?? '')) ? String(value) : '');
export function parseResponse(text) {
    return JSON.parse(text, (key, value, context) => typeof value === 'number' &&
        (key === 'msg_key' || !Number.isSafeInteger(value)) &&
        /^\d+$/.test(context?.source ?? '')
        ? context.source
        : value);
}
async function thread(request, route, includeParent) {
    const found = new Map();
    for (let page = 1;; page++) {
        const data = await request(api +
            '/x/v2/reply/reply?' +
            new URLSearchParams({
                type: '1',
                oid: route.oid,
                root: route.root,
                pn: String(page),
                ps: '20',
            })).catch((error) => {
            if ([-404, 12002].includes(error.apiCode))
                return null;
            throw error;
        });
        for (const row of [data?.root, ...(data?.replies ?? [])]) {
            if (id(row?.oid) !== route.oid || Number(row.type) !== 1)
                continue;
            const rpid = id(row.rpid);
            const isRoot = rpid === route.root && String(row.root) === '0' && String(row.parent) === '0';
            const isChild = id(row.root) === route.root && Boolean(id(row.parent));
            if (rpid && (isRoot || isChild))
                found.set(rpid, row);
        }
        const source = found.get(route.rpid);
        const parent = found.get(id(source?.parent));
        if (source && (!includeParent || !id(source.parent) || parent))
            return { source, parent };
        if (!data?.replies?.length ||
            page * Number(data.page?.size || 20) >= Number(data.page?.count || 0))
            return { source, parent };
    }
}
export function videoComments(request, csrf, signal) {
    function content(text) {
        const message = text?.trim();
        if (!message)
            throw new DeliveryError('评论正文为空', 'rejected');
        return message;
    }
    async function resolveVideo(bvid) {
        if (!video.test(bvid))
            throw new DeliveryError('无效的视频 BV 号', 'rejected');
        const info = await request(api + '/x/web-interface/view?bvid=' + encodeURIComponent(bvid));
        const oid = id(info?.aid);
        if (!oid || info?.bvid !== bvid)
            throw new DeliveryError('找不到目标视频', 'rejected');
        return oid;
    }
    async function post(oid, message, root = '0', parent = '0') {
        signal.throwIfAborted();
        const body = new URLSearchParams({
            type: '1',
            oid,
            root,
            parent,
            message,
            csrf,
            plat: '1',
        });
        const result = await request(api + '/x/v2/reply/add', body).catch((error) => {
            if (error.apiCode !== undefined)
                throw new DeliveryError(error.message, 'rejected');
            const target = parent === '0' ? '视频评论区' : '父评论 ' + parent + ' 的回复记录';
            throw new DeliveryError('评论提交结果未知，请在站内核对' + target, 'unknown');
        });
        const receipt = id(result?.rpid_str ?? result?.rpid ?? result?.reply?.rpid);
        if (!receipt)
            throw new DeliveryError('平台未返回新评论 ID，发送结果待核对', 'unknown');
        return { rpid: receipt };
    }
    async function replyTo(oid, root, parent, text) {
        if (!id(root) || !id(parent))
            throw new DeliveryError('无效的目标评论', 'rejected');
        const message = content(text);
        const { source } = await thread(request, { oid, root, rpid: parent }, false);
        if (!source || Number(source.state) < 0)
            throw new DeliveryError('目标评论已删除或不可见', 'rejected');
        return post(oid, message, root, parent);
    }
    return {
        thread: (route, includeParent) => thread(request, route, includeParent),
        notifications: (feed, query) => request(api + '/x/msgfeed/' + feed + '?' + query),
        videoByAid: (oid) => request(api + '/x/web-interface/view?aid=' + oid).catch((error) => {
            if (error.apiCode === -404)
                return null;
            throw error;
        }),
        replyTo,
        async create({ bvid, text }) {
            const message = content(text);
            return post(await resolveVideo(bvid), message);
        },
        async reply({ bvid, rootRpid, parentRpid, text, }) {
            return replyTo(await resolveVideo(bvid), rootRpid, parentRpid, text);
        },
    };
}
