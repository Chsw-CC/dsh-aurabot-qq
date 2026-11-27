const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE

interface QuietWindow { quietStart?: string; quietEnd?: string }
const QUIET: Required<QuietWindow> = { quietStart: '23:30', quietEnd: '08:30' }

export function clockText(hh, mm) {
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** `"8:00"` / `"08:00"` → `{ hh, mm, text }`；非法值回退 fallback。 */
export function parseClock(value, fallback = '08:00') {
  const pick = (raw) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(raw ?? '').trim());
    if (!m) return null;
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    if (hh > 23 || mm > 59) return null;
    return { hh, mm };
  };
  const parsed = pick(value) ?? pick(fallback) ?? { hh: 8, mm: 0 };
  return { ...parsed, text: clockText(parsed.hh, parsed.mm) };
}

export function minutesOfDay(at) {
  const d = new Date(at);
  return d.getHours() * 60 + d.getMinutes();
}

/** 安静时段是否包含 now；quietStart === quietEnd 视为不启用。 */
export function inQuietHours(now, config: QuietWindow = QUIET) {
  const start = parseClock(config.quietStart, '23:30');
  const end = parseClock(config.quietEnd, '08:30');
  if (start.text === end.text) return false;
  const s = start.hh * 60 + start.mm;
  const e = end.hh * 60 + end.mm;
  const m = minutesOfDay(now);
  return s < e ? (m >= s && m < e) : (m >= s || m < e);
}

/** 下一个「安静结束」时刻（严格晚于 now）。 */
export function quietEndAfter(now, config: QuietWindow = QUIET) {
  const end = parseClock(config.quietEnd, '08:30');
  const d = new Date(now);
  d.setHours(end.hh, end.mm, 0, 0);
  while (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** 下一天的起点（安静结束优先；没设安静时段就取次日 00:05）。 */
export function nextDayStartAfter(now, config: QuietWindow = QUIET) {
  const start = parseClock(config.quietStart, '23:30');
  const end = parseClock(config.quietEnd, '08:30');
  if (start.text !== end.text) return quietEndAfter(now, config);
  const d = new Date(now);
  d.setHours(0, 5, 0, 0);
  while (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

export function normalizeCounts(raw, len) {
  const out = new Array(len).fill(0);
  if (Array.isArray(raw)) {
    for (let h = 0; h < len; h += 1) {
      const n = Number(raw[h]);
      if (Number.isFinite(n) && n > 0) out[h] = Math.min(9999, Math.round(n));
    }
  }
  return out;
}

export const normalizeReplyHours = (raw) => normalizeCounts(raw, 24)

/**
 * 基于直方图给候选时刻找更好的落点：只在 +0~maxShift 内向后找，
 * 且只有某小时的回复密度明显更高（>1.1×）才移过去；样本 <5 条时不偏置。
 */
export function bestReplyHourShift(at, replyHours = [], { maxShiftMs = 3 * HOUR }: { maxShiftMs?: number } = {}) {
  const hist = normalizeReplyHours(replyHours);
  const total = hist.reduce((s, v) => s + v, 0);
  if (total < 5) return 0;
  const score = (t) => hist[new Date(t).getHours()] / total;
  let best = 0;
  let bestScore = score(at);
  for (let off = 15 * MINUTE; off <= maxShiftMs; off += 15 * MINUTE) {
    const s = score(at + off);
    if (s > bestScore * 1.1) { bestScore = s; best = off; }
  }
  return best;
}
