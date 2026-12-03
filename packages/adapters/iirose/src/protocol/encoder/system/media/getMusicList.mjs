import { decode } from '../../../utils/entities.mjs';
export const MEDIA_LIST_RESPONSE_PREFIX = 'a1';
// 查询当前歌单
export default function getMusicList() {
    return '%a';
}
/**
 * 解析媒体列表回调
 * @param message 消息
 * @returns {MediaListItem[] | undefined}
 */
export const parseMusicList = (message) => {
    if (message.startsWith(MEDIA_LIST_RESPONSE_PREFIX)) {
        const content = message.substring(MEDIA_LIST_RESPONSE_PREFIX.length);
        if (!content)
            return []; // 歌单为空
        const result = content.split('<').map((e, i) => {
            const tmp = e.split('>');
            return {
                id: `${i}_${tmp[0]}`,
                length: Number(tmp[0]),
                title: decode(tmp[1]),
                artist: decode((tmp[2] || '').replace(/^@\d+/, '')),
                requester: decode(tmp[3] || ''),
                cover: `http${tmp[4] || ''}`,
            };
        });
        return result;
    }
};
