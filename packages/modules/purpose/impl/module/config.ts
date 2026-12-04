import { isOn } from '../../../../../src/core/config/state/switch.ts'
import { ownerId as configOwner } from '../../../../../src/core/config/owners.ts'
import { quietWindowOf } from '../../../../../src/core/support/time/time-window.ts'
import { cleanOutboundText } from '../../../../../src/chat/reply/index.ts'
import { splitReplyMessages } from '../../../../../src/chat/reply/format/messages.ts'
import { selfNames } from '../../../../../src/persona/personas.ts'
import { normalizeSelection } from '../../../../../src/core/config/chat-model.ts'
import {
  DEFAULT_PURPOSE_CONFIG, PURPOSE_NEEDS, NEED_LABELS,
  normalizePurposeConfig, createPurposeState, normalizePurposeState,
  ensurePurposeDay, ensurePurposeSchedule, planNextFire, evaluatePurposeTick,
  markPurposeDelivered, markPurposeSkip, applyPurposeOutcome,
  collectMaterials, analyzePersona, deriveDrives, formGoalHypotheses, applyPersonaOverrides,
  inQuietHours,
  minePurposeSeeds, selectPurpose, buildPurposePrompt, parsePurposeMemo, emotionProfile,
  summarizePurposeState, recordOwnerReplyHours, formatMaterialLine,
} from '../engine/index.ts'

type PurposeConfigOptions = Partial<Record<'speakUp' | 'ext' | 'enabled' | 'owners' | 'ownerName', any>>

export const MINUTE = 60_000
export const MOOD_PREFIX = '【系统提醒，不是主人说的话】（她主动找你）'
export const SILENCE = '[沉默]'

export const clip = (text, max = 120) => {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim()
  return s.length > max ? `${s.slice(0, max)}…` : s
}
export const clampInt = (v, d, lo, hi) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d
}

/**
 * 把 Aurabot 配置映射成引擎配置。
 * 醒着窗口（speakUp.awakeFrom/awakeTo）是唯一真相，引擎的安静时段由它派生；
 * 调参走本模块自己的设置面 cfg.ext.purpose.*。
 */
export function purposeConfig(cfg : PurposeConfigOptions = {}) {
  const su = cfg.speakUp || {}
  const ext = (cfg.ext && cfg.ext.purpose) || {}
  const awakeFrom = clampInt(ext.awakeFrom ?? su.awakeFrom, 8, 0, 24)
  const awakeTo = clampInt(ext.awakeTo ?? su.awakeTo, 23, 0, 24)
  // 醒着窗口的补集 = 安静时段；from > to 是跨天窗口（如 9 点到次日 3 点），安静时段为 3 点–9 点。
  // awakeTo=24 是「醒到午夜」不是全天：7~24 ⇒ 安静 00:00~07:00；只有 0~24（真全天醒）才关闭安静时段。
  const quiet = quietWindowOf(awakeFrom, awakeTo)
  // normalizePurposeConfig 只认引擎字段，打分模型在归一化后补挂（面板下拉同款结构校验）
  return {
    ...normalizePurposeConfig({
      enabled: isOn(cfg) && isOn(ext),
      ownerUin: configOwner(cfg),
      gapMinMs: clampInt(ext.minIntervalMinutes ?? su.minIntervalMinutes, 90, 5, 2880) * MINUTE,
      gapMaxMs: clampInt(ext.maxIntervalMinutes ?? su.maxIntervalMinutes, 240, 5, 2880) * MINUTE,
      initialDelayMinMs: clampInt(ext.initialDelayMinutes, 15, 1, 720) * MINUTE,
      dailyMax: clampInt(ext.maxPerDay ?? su.maxPerDay, 3, 0, 20),
      idleThresholdMs: clampInt(ext.idleMinutes ?? su.idleMinutes, 40, 0, 1440) * MINUTE,
      minMaterials: clampInt(ext.minMaterials, DEFAULT_PURPOSE_CONFIG.minMaterials, 0, 20),
      maxMaterials: clampInt(ext.maxMaterials, DEFAULT_PURPOSE_CONFIG.maxMaterials, 6, 80),
      maxCandidates: clampInt(ext.maxCandidates, DEFAULT_PURPOSE_CONFIG.maxCandidates, 3, 10),
      promptMaxChars: clampInt(ext.promptMaxChars, DEFAULT_PURPOSE_CONFIG.promptMaxChars, 4000, 30000),
      ...quiet,
    }),
    // 素材打分模型（面板「目的引擎」卡下拉选；不配 = 用关键词法，零额外成本）。
    scoringModel: normalizeSelection(ext.scoringModel),
    // 追问开关：读保持双层兼容——ext.purpose.nudge 覆写位优先，
    // 老用户的 speakUp.nudge 仍生效；两边都没设时默认开（与 speakUp.nudge 默认一致）。
    // 注意不能把 nudge 放进模块 defaults：defaults 填充会把 ext.purpose.nudge 落成 true，
    // 老用户「speakUp.nudge=false」的关断就会被覆写位洗掉。
    nudge: ext.nudge ?? su.nudge ?? true,
  }
}

/** 模型回包清洗：去掉备忘段、引号、自称前缀；空/沉默返回 ''。 */
export function cleanReply(raw, options, cfg?) {
  let s = String(raw ?? '')
  const cut = /(^|\n)\s*(?:[【\[]\s*(?:目的|需求|情绪|类型|状态|待续)\s*[】\]]|[【\[]?\s*内部备忘)/.exec(s)
  if (cut) s = s.slice(0, cut.index) // 内部备忘不发到 QQ
  s = s.replace(/^[「“"'']+/, '').replace(/[」”"'']+$/, '')
  for (const name of selfNames(cfg)) {
    if (s.slice(0, name.length).toLowerCase() !== name.toLowerCase()) continue
    const tail = s.slice(name.length)
    if (/^\s*[:：]/.test(tail)) { s = tail.replace(/^\s*[:：]\s*/, ''); break }
  }
  s = cleanOutboundText(s, options).trim()
  if (!s || s.replace(/\s/g, '').startsWith(SILENCE)) return ''
  return s
}

/** 后台可以读取整份决策和备忘；聊天平台只接收模型明确圈出的消息。 */
export function cleanPurposeMessages(raw, options, cfg?) {
  return splitReplyMessages(String(raw ?? ''), true)
    .map(({ body }) => cleanReply(body, options, cfg))
    .filter(Boolean)
    .map(body => `<message>${body}</message>`).join('')
}
