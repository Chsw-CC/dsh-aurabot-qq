import { localOffsetLabel, localPeriodLabel } from "../../../core/support/time/local-clock.js";
export function currentTimeLine(now = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    const h = now.getHours();
    const period = localPeriodLabel(h);
    const tz = localOffsetLabel(now);
    return `【当前本机时间】${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} 星期${'日一二三四五六'[now.getDay()]} ${period} ${pad(h)}:${pad(now.getMinutes())}（${tz}）。此时间为唯一权威本地时间，请忽略底层运行时附带的英文 UTC 采样时间，不要自行换算时区或混淆凌晨与中午。必须留意你要插嘴、发言的话题与现在相隔多久，注意话题的时效性。不建议再提起旧的话题。`;
}
