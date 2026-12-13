import { DEFAULT_EMOTIONS, emotionLabels, emotionProfiles, profileOf, resolveEmotion, } from "../../../../../../src/persona/emotions.js";
import { PURPOSE_STATE_VERSION, FOLLOW_UP_WEIGHT, DEFAULT_PURPOSE_CONFIG, MINUTE, HOUR, DAY, isPlainObject, clampInt, clip, redactNumbers, } from "./types.js";
import { clamp01 } from "../goal/goals.js";
export const DESIRE_RE = /想玩|想吃|想买|想去|想要|好想|想试试|想学|求推荐|求带/;
export const PLAN_RE = /明天|后天|周末|下周|考试|面试|加班|出差|回家|生日|旅行|医院|搬家|开会|比赛|约会|放假|开学/;
export const QUESTION_RE = /[?？]|吗|呢|怎么|为什么|有没有|要不要|能不能|是不是|咋/;
export const PROMISE_RE = /回头|下次|改天|待会|晚点|明天|之后|再聊|再告诉|再说/;
export const PURPOSE_NEEDS = Object.freeze([
    'play',
    'learn',
    'install',
    'connect',
    'care',
    'share',
    'identity',
    'create',
    'consume',
]);
export const NEED_LABELS = Object.freeze({
    play: '玩',
    learn: '学',
    install: '装',
    connect: '陪',
    care: '关心',
    share: '分享',
    identity: '自我',
    create: '创作',
    consume: '体验',
});
export const ACTION_LABELS = Object.freeze({
    share: '分享',
    ask: '索取',
    invite: '邀请',
    confide: '倾诉',
    follow: '追问',
    curiosity: '好奇',
});
export const EMOTION_LABELS = emotionLabels(DEFAULT_EMOTIONS);
export const EMOTION_PROFILES = emotionProfiles(DEFAULT_EMOTIONS);
export function emotionProfile(emotion, emotions = DEFAULT_EMOTIONS) {
    return profileOf(emotions, emotion);
}
export function emotionLabelFor(emotions, emotion) {
    if (!emotion)
        return '';
    const labels = emotionLabels(emotions);
    if (labels[emotion])
        return labels[emotion];
    const resolved = resolveEmotion(emotions, emotion);
    return resolved ? labels[resolved] || '' : '';
}
export const DEFAULT_DRIVES = Object.freeze({
    play: 0.2,
    learn: 0.12,
    install: 0.1,
    connect: 0.28,
    care: 0.22,
    share: 0.2,
    identity: 0.14,
    create: 0.05,
    consume: 0.05,
});
const NEED_WORDS = Object.freeze({
    play: [
        '游戏',
        '玩',
        '联机',
        '开黑',
        '副本',
        '抽卡',
        '主机',
        'steam',
        'switch',
        '手游',
        '桌游',
        '比赛',
        '攻略',
        '怎么玩',
        'mod',
        '皮肤',
    ],
    learn: [
        '教程',
        '原理',
        '解析',
        '知识',
        '课程',
        '论文',
        '科普',
        '技巧',
        '拆解',
        '学会',
        '怎么做到',
        '为什么',
    ],
    install: [
        '插件',
        '安装',
        '配置',
        '部署',
        '工具',
        '软件',
        '更新',
        '扩展',
        '源码',
        'harness',
        'dsh',
        '装好',
        '装上',
        '装个',
        '想装',
    ],
    connect: [
        '主人',
        '陪',
        '寂寞',
        '孤独',
        '抱',
        '亲',
        '喜欢',
        '爱',
        '关系',
        '一起',
        '聊天',
        '晚安',
        '早安',
        '想你',
    ],
    care: [
        '面试',
        '考试',
        '加班',
        '累',
        '生病',
        '医院',
        '压力',
        '难过',
        '开心',
        '吃饭',
        '睡觉',
        '工作',
        '休息',
    ],
    share: ['好笑', '离谱', '可爱', '好看', '梗', '笑死', '分享', '给你看', '有趣', '震撼', '绝了'],
    identity: ['ai', '机器人', '人机', '意识', '记忆', '自我', '是谁', '模型', '人格', '灵魂'],
    create: ['写文', '画画', '二创', '剪辑', '编曲', '做视频', '手工', '创作', '拍'],
    consume: ['想吃', '想喝', '想买', '想去', '展览', '店', '旅行', '门票', '礼物', '好吃', '好喝'],
});
const PERSONA_WORDS = Object.freeze({
    play: ['游戏', '爱玩', '贪玩', '娱乐', '二次元', '番剧', '梗', '好玩', '轻松'],
    learn: ['好奇', '好学', '学习', '研究', '知识', '技术', '原理', '聪明', '思考'],
    install: ['技术', '插件', '工具', '动手', '折腾', '配置', '代码', 'dsh', 'harness'],
    connect: ['黏人', '粘人', '怕孤独', '寂寞', '陪伴', '依赖', '亲近', '撒娇', '想主人', '缺爱'],
    care: ['温柔', '关心', '体贴', '照顾', '心软', '共情', '在意'],
    share: ['话多', '话痨', '分享', '表达', '吐槽', '嘴碎', '爱说'],
    identity: ['ai', '机器人', '自我', '身份', '意识', '存在', '人格', '灵魂', '人机'],
    create: ['创作', '写文', '画画', '做视频', '剪辑', '手工', '想表达'],
    consume: ['吃', '美食', '零食', '甜', '买', '逛', '旅行', '可爱的东西'],
});
export const POSITIVE_RE = /开心|喜欢|爱|可爱|好笑|笑死|厉害|治愈|温暖|惊喜|幸福|好玩|想玩|想吃|绝了|赞/;
export const NEGATIVE_RE = /难过|累|焦虑|害怕|孤独|寂寞|羡慕|嫉妒|生气|烦|压力|遗憾|哭|担心|崩溃/;
const AROUSAL_RE = /笑死|炸|疯|激动|震撼|刺激|太|超|绝了|!!!|！！/;
export const RELATION_RE = /爱|关系|人机|机器人|ai|寂寞|孤独|陪|想你|主人/;
const SELF_REF_RE = /ai|人工智能|机器人|模型|人格|插件|harness|dsh/;
const NEG_PREFIX_RE = /(?:不想|不要|不用|没有|没什么|别|不爱|懒得|不打算|无意|拒绝|取消|放弃)/;
export function isNegated(text, index) {
    if (index < 0)
        return false;
    return NEG_PREFIX_RE.test(String(text ?? '').slice(Math.max(0, index - 4), index));
}
export function findAffirmative(text, word) {
    const t = String(text ?? '').toLowerCase();
    const w = String(word ?? '').toLowerCase();
    if (!w)
        return false;
    let idx = t.indexOf(w);
    while (idx >= 0) {
        if (!isNegated(t, idx))
            return true;
        idx = t.indexOf(w, idx + w.length);
    }
    return false;
}
export function normalizeDrives(input) {
    const out = { ...DEFAULT_DRIVES };
    if (!input || typeof input !== 'object')
        return out;
    for (const need of PURPOSE_NEEDS) {
        const n = Number(input[need]);
        if (Number.isFinite(n))
            out[need] = Math.min(1, Math.max(0, n));
    }
    return out;
}
export function needAffinity(text, roleName = '', roleAliases = []) {
    const t = String(text ?? '').toLowerCase();
    const out = {};
    let any = 0;
    for (const need of PURPOSE_NEEDS) {
        let hits = 0;
        for (const word of NEED_WORDS[need])
            if (findAffirmative(t, word))
                hits += 1;
        if (need === 'identity' &&
            [roleName, ...roleAliases].some((name) => name && t.includes(String(name).toLowerCase())))
            hits += 1;
        const value = Math.min(1, hits / 2.5);
        out[need] = value;
        if (value > 0)
            any += 1;
    }
    if (!any)
        out.share = 0.3;
    if (out.install > 0 && out.identity > 0)
        out.identity = Math.min(1, out.identity + 0.2);
    if (out.play > 0 && out.connect > 0)
        out.play = Math.min(1, out.play + 0.15);
    return out;
}
const PERSONA_OVERRIDES = Object.freeze([
    { key: 'riskScale', value: 1.25, words: ['胆小', '谨慎', '怕麻烦', '稳重点', '别乱花钱'] },
    { key: 'riskScale', value: 0.8, words: ['大胆', '敢试', '爱折腾', '勇于尝试'] },
    { key: 'dailyMaxBonus', value: 1, words: ['话痨', '话多', '爱分享', '多聊聊', '嘴碎'] },
    { key: 'dailyMaxBonus', value: -1, words: ['高冷', '少打扰', '别烦我', '安静点'] },
    { key: 'connectFloor', value: 0.1, words: ['黏人', '粘人', '怕孤独', '缺爱'] },
]);
export function analyzePersona(text) {
    const raw = String(text ?? '');
    const t = raw.toLowerCase();
    const bias = {};
    const traits = [];
    for (const need of PURPOSE_NEEDS) {
        let hits = 0;
        for (const word of PERSONA_WORDS[need])
            if (t.includes(String(word).toLowerCase()))
                hits += 1;
        const value = Math.min(0.28, hits * 0.07);
        bias[need] = value;
        if (hits > 0)
            traits.push({ need, label: NEED_LABELS[need], hits, bias: value });
    }
    traits.sort((a, b) => b.hits - a.hits || b.bias - a.bias);
    const overrides = {};
    const bestIdx = {};
    for (const rule of PERSONA_OVERRIDES) {
        for (const word of rule.words) {
            const idx = t.indexOf(word);
            if (idx < 0)
                continue;
            if (bestIdx[rule.key] == null || idx < bestIdx[rule.key]) {
                bestIdx[rule.key] = idx;
                overrides[rule.key] = rule.value;
            }
        }
    }
    return {
        bias,
        traits,
        overrides,
        text: clip(raw.replace(/\s+/g, ' ').trim(), 300),
        hasText: Boolean(raw.trim()),
    };
}
export function applyPersonaOverrides(config, persona = null) {
    const ov = persona?.overrides;
    if (!ov || typeof ov !== 'object')
        return config;
    const out = { ...config };
    if (Number.isFinite(ov.riskScale)) {
        out.riskScale = Math.min(2, Math.max(0.3, (Number(config.riskScale) || 1) * ov.riskScale));
    }
    if (Number.isFinite(ov.dailyMaxBonus) && (Number(out.dailyMax) || 0) > 0) {
        out.dailyMax = clampInt(out.dailyMax + ov.dailyMaxBonus, out.dailyMax, 0, 24);
    }
    out.connectFloor = Number.isFinite(ov.connectFloor)
        ? Math.min(0.3, Math.max(0, ov.connectFloor))
        : 0;
    return out;
}
export function cleanTopic(text, max = 24) {
    const s = String(text ?? '')
        .replace(/^[《「【\[\s]+|[》」】\]\s]+$/g, '')
        .replace(/[，。！？；、,.!?;:~～]+$/g, '')
        .replace(/[吗呢啊吧呀哦嘛啦]+$/g, '')
        .replace(/(怎么玩|怎么样|是什么|好不好|在哪|多少钱|干什么|是什么样)$/g, '')
        .replace(/[，。！？；、,.!?;:~～]+$/g, '')
        .trim();
    return s.length > max ? `${s.slice(0, max)}…` : s;
}
export function extractTopic(text, title = '') {
    if (title)
        return cleanTopic(title);
    const raw = String(text ?? '');
    const quoted = /《([^》]{2,30})》|「([^」]{2,30})」|【([^】]{2,30})】/.exec(raw);
    if (quoted)
        return cleanTopic(quoted[1] || quoted[2] || quoted[3]);
    const afterDemonstrative = /(?:那个|这个|一个|这款|那款|一部|一款)([^\s，。！？；、,.!?;]{2,18})/.exec(raw);
    if (afterDemonstrative)
        return cleanTopic(afterDemonstrative[1]);
    const plugin = /([\u4e00-\u9fffA-Za-z0-9_-]{2,16}插件)/.exec(raw);
    if (plugin)
        return cleanTopic(plugin[1]);
    return cleanTopic(clip(raw, 18));
}
function isSelfReference(text, roleName = '', roleAliases = []) {
    const raw = String(text ?? '').toLowerCase();
    if ([roleName, ...roleAliases].some((name) => name && raw.includes(String(name).toLowerCase())))
        return true;
    return SELF_REF_RE.test(raw);
}
export function emotionCues(text) {
    const raw = String(text ?? '');
    return {
        positive: POSITIVE_RE.test(raw),
        negative: NEGATIVE_RE.test(raw),
        arousal: AROUSAL_RE.test(raw) ? 0.85 : 0.4,
    };
}
export function enrichMaterial(item, roleName = '', roleAliases = []) {
    const text = `${item?.title ?? ''} ${item?.text ?? ''} ${item?.quote ?? ''}`;
    return {
        ...item,
        selfRef: isSelfReference(text, roleName, roleAliases),
        needAffinity: needAffinity(text, roleName, roleAliases),
        topic: item?.topic || extractTopic(text, item?.title),
        cues: emotionCues(text),
    };
}
export function deriveDrives({ drives, drivesAt = 0, materials = [], now = Date.now(), lastMasterAt = 0, personaBias = null, needFeedback = null, halfLifeHours = 8, connectFloor = 0, } = {}) {
    const next = normalizeDrives(drives);
    const hours = drivesAt > 0 ? Math.min(72, Math.max(0, (now - drivesAt) / HOUR)) : 0;
    const decay = Math.pow(0.5, hours / Math.max(1, Number(halfLifeHours) || 8));
    for (const need of PURPOSE_NEEDS) {
        next[need] = DEFAULT_DRIVES[need] + (next[need] - DEFAULT_DRIVES[need]) * decay;
    }
    if (needFeedback && typeof needFeedback === 'object') {
        for (const need of PURPOSE_NEEDS) {
            const s = needFeedback[need];
            const pos = Number(s?.positive) || 0;
            const neg = Number(s?.negative) || 0;
            if (pos + neg < 5)
                continue;
            if (pos / (pos + neg) >= 0.6) {
                next[need] = Math.min(1, Math.max(next[need], DEFAULT_DRIVES[need] + 0.08));
            }
            else if (pos / (pos + neg) <= 0.3) {
                next[need] = DEFAULT_DRIVES[need] + (next[need] - DEFAULT_DRIVES[need]) * 0.85;
            }
        }
    }
    if (personaBias && typeof personaBias === 'object') {
        for (const need of PURPOSE_NEEDS) {
            const bias = Number(personaBias[need]);
            if (Number.isFinite(bias) && bias > 0) {
                next[need] = Math.min(1, Math.max(next[need], DEFAULT_DRIVES[need] + Math.min(0.3, bias)));
            }
        }
    }
    const hoursSinceMaster = lastMasterAt > 0 ? Math.max(0, (now - lastMasterAt) / HOUR) : 24;
    next.connect = Math.min(0.95, next.connect + Math.min(0.5, (hoursSinceMaster / 24) * 0.4));
    const cFloor = Math.min(0.3, Math.max(0, Number(connectFloor) || 0));
    if (cFloor > 0)
        next.connect = Math.min(0.95, Math.max(next.connect, DEFAULT_DRIVES.connect + cFloor));
    for (const material of materials.slice(0, 24)) {
        const affinity = material.needAffinity ?? needAffinity(`${material.title ?? ''} ${material.text ?? ''}`);
        for (const need of PURPOSE_NEEDS) {
            next[need] = Math.min(1, next[need] + affinity[need] * 0.045);
        }
    }
    return { drives: next, drivesAt: now };
}
export function topNeedOf(affinity, drives = DEFAULT_DRIVES) {
    let best = 'share';
    let bestScore = -1;
    for (const need of PURPOSE_NEEDS) {
        const score = (Number(affinity?.[need]) || 0) * (0.35 + (Number(drives?.[need]) || 0));
        if (score > bestScore) {
            best = need;
            bestScore = score;
        }
    }
    return best;
}
export function appraiseMaterial({ material, need, now = Date.now(), lastMasterAt = 0, } = {}) {
    const text = `${material?.title ?? ''} ${material?.text ?? ''}`;
    const cues = material?.cues ?? emotionCues(text);
    const self = Boolean(material?.selfRef);
    const hoursSinceMaster = lastMasterAt > 0 ? Math.max(0, (now - lastMasterAt) / HOUR) : 24;
    if (self && RELATION_RE.test(text) && hoursSinceMaster >= 6)
        return 'lonely';
    if (/羡慕|嫉妒|别人|他们|都在/.test(text) && !self)
        return 'envious';
    if (need === 'care' && cues.negative)
        return 'worried';
    if (need === 'identity' && self && cues.positive)
        return 'proud';
    if (need === 'learn' || need === 'install' || need === 'identity')
        return 'curious';
    if ((need === 'play' || need === 'consume') && (cues.positive || cues.arousal > 0.6))
        return 'excited';
    if (need === 'connect' && cues.positive)
        return 'affectionate';
    if (need === 'share' && (cues.positive || cues.arousal > 0.6))
        return 'amused';
    if (!cues.positive && !cues.negative && hoursSinceMaster >= 8)
        return 'bored';
    return 'content';
}
export function satisfyDrives(drives, { need = '', action = '', outcome = 'sent' } = {}) {
    const next = normalizeDrives(drives);
    if (outcome === 'sent') {
        if (need && next[need] != null)
            next[need] *= 0.45;
        if (action === 'confide' || need === 'connect')
            next.connect *= 0.55;
        next.share *= 0.9;
    }
    else if (outcome === 'silent') {
        if (need && next[need] != null)
            next[need] *= 0.85;
    }
    return next;
}
export function normalizeMoods(raw = {}) {
    const next = {};
    if (isPlainObject(raw)) {
        for (const emotion of Object.keys(EMOTION_LABELS)) {
            const v = Number(raw[emotion]);
            if (Number.isFinite(v))
                next[emotion] = clamp01(v);
        }
    }
    return next;
}
export function deriveMoods({ moods = {}, moodsAt = 0, lastEmotion = '', now = Date.now(), halfLifeHours = 6, } = {}) {
    const next = normalizeMoods(moods);
    const hours = moodsAt > 0 ? Math.min(72, Math.max(0, (now - moodsAt) / HOUR)) : 0;
    const decay = Math.pow(0.5, hours / Math.max(1, Number(halfLifeHours) || 6));
    for (const emotion of Object.keys(next))
        next[emotion] *= decay;
    if (EMOTION_LABELS[lastEmotion]) {
        next[lastEmotion] = Math.min(1, (next[lastEmotion] || 0) + 0.45);
    }
    return { moods: next, moodsAt: now };
}
export const GOAL_OWNERS = Object.freeze(['self', 'owner', 'member', 'media']);
export const GOAL_OWNER_LABELS = Object.freeze({
    self: '我',
    owner: '主人',
    member: '群友',
    media: '视频里',
});
export const GOAL_STATUSES = Object.freeze([
    'hypothesis',
    'active',
    'confirmed',
    'rejected',
    'done',
    'expired',
]);
