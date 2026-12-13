const DAY_MINUTES = 1440;
const DAY_HOURS = 24;
function num(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}
const mod = (value, base) => ((value % base) + base) % base;
const pad2 = (value) => String(value).padStart(2, '0');
export function isFullDayWindow(from, to) {
    return mod(Math.round(num(from, 0)), DAY_HOURS) === mod(Math.round(num(to, DAY_HOURS)), DAY_HOURS);
}
export function inHourWindow(at, from, to) {
    const f = mod(Math.round(num(from, 0)), DAY_HOURS);
    const t = mod(Math.round(num(to, DAY_HOURS)), DAY_HOURS);
    if (f === t)
        return true;
    const h = new Date(at).getHours();
    return f < t ? h >= f && h < t : h >= f || h < t;
}
export function nextWindowStart(at, from) {
    const f = mod(Math.round(num(from, 0)), DAY_HOURS);
    const d = new Date(at);
    d.setHours(f, 0, 0, 0);
    while (d.getTime() <= at)
        d.setDate(d.getDate() + 1);
    return d.getTime();
}
export function quietWindowOf(from, to) {
    if (isFullDayWindow(from, to))
        return { quietStart: '00:00', quietEnd: '00:00' };
    const f = mod(Math.round(num(from, 0)), DAY_HOURS);
    const t = mod(Math.round(num(to, DAY_HOURS)), DAY_HOURS);
    return { quietStart: `${pad2(t)}:00`, quietEnd: `${pad2(f)}:00` };
}
export function inMinuteWindow(minuteOfDay, fromMin, toMin) {
    const f = mod(num(fromMin, 0), DAY_MINUTES);
    const t = mod(num(toMin, 0), DAY_MINUTES);
    const m = mod(num(minuteOfDay, 0), DAY_MINUTES);
    if (f === t)
        return true;
    return f < t ? m >= f && m < t : m >= f || m < t;
}
export function windowMinutes(fromMin, toMin) {
    const f = mod(num(fromMin, 0), DAY_MINUTES);
    const t = mod(num(toMin, 0), DAY_MINUTES);
    if (f === t)
        return DAY_MINUTES;
    return t > f ? t - f : DAY_MINUTES - f + t;
}
