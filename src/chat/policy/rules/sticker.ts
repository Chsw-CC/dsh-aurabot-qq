import { isOwner } from './access.ts'
import { listMembership } from '../../inbound/filter/global-access.ts'

export function canCollectSticker(
  cfg,
  sender: { kind: string; userId: string; platform: string; botId: string; authority?: number },
  manual = false,
) {
  const settings = cfg.stickers
  if (!settings?.enabled || (!manual && !settings.collect) || !sender.userId) return false
  if (
    !(sender.kind === 'group'
      ? settings.fromGroups
      : sender.kind === 'private' && settings.fromPrivate)
  )
    return false
  if (settings.collectWho === 'trusted' && (sender.authority ?? 0) >= 4) return true
  if (settings.collectWho === 'all') return true
  if (settings.collectWho === 'privateWhitelist') {
    return (
      listMembership(
        cfg.inboundAccess,
        { platform: sender.platform, id: sender.botId },
        { type: 'private', channelId: sender.userId, userId: sender.userId },
        false,
      ) === 'whitelisted'
    )
  }
  return isOwner(cfg, sender.userId, sender)
}

const KEYWORDS = [
  '图',
  '表情',
  '贴纸',
  '照片',
  '相片',
  '截图',
  '截屏',
  '动图',
  '梗图',
  '斗图',
  '一张',
  '这张',
  '那张',
  '几张',
  '两张',
  '多张',
  '来张',
  '发张',
  '整张',
  '换张',
  '一幅',
  '这幅',
  '那幅',
  '几幅',
  '一套',
  '这套',
  '那套',
  '看看',
  '看这',
  '看那',
  '看个',
  '看一',
  '瞧瞧',
  '瞅瞅',
  '瞅这',
  '给你看',
  '给大家看',
  '给你发',
  '发给你',
  '发你',
  '发个',
  '发一',
  '发来',
  '给你整',
  '整一个',
  '整一张',
  '来一个',
  '来个',
  '换一个',
  '换个',
  '安排一个',
  '送你',
  '送个',
  '收下',
  '收藏',
  '配个',
  '配一',
]
const ENGLISH = /\b(?:images?|pictures?|photos?|stickers?|memes?|gifs?|pics?|emojis?)\b/i

export function hasReplyStickerKeywords(items) {
  const body = items
    .filter((item) => item.kind === 'text' || item.kind === 'voice')
    .map((item) => String(item.value ?? '').replace(/<[^>]*>/g, ''))
    .join('\n')
  return KEYWORDS.some((word) => body.includes(word)) || ENGLISH.test(body)
}

export function preserveReplyStickers(items) {
  return (
    (items.length > 0 && items.every((item) => item.kind === 'sticker')) ||
    hasReplyStickerKeywords(items)
  )
}
