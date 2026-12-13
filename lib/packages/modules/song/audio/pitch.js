const MIN_HZ = 60;
const MAX_HZ = 700;
const MALE_FEMALE_SPLIT = 165;
export function medianF0(samples, rate) {
    const win = Math.round(rate * 0.064);
    const hop = Math.round(rate * 0.02);
    const minLag = Math.floor(rate / MAX_HZ);
    const maxLag = Math.min(win - 1, Math.ceil(rate / MIN_HZ));
    const d = new Float32Array(maxLag + 1);
    const found = [];
    for (let start = 0; start + win + maxLag < samples.length; start += hop) {
        let energy = 0;
        for (let i = 0; i < win; i++)
            energy += samples[start + i] * samples[start + i];
        if (energy / win < 1e-4)
            continue;
        for (let lag = 1; lag <= maxLag; lag++) {
            let s = 0;
            for (let i = 0; i < win; i++) {
                const v = samples[start + i] - samples[start + i + lag];
                s += v * v;
            }
            d[lag] = s;
        }
        let sum = 0;
        const cmnd = new Float32Array(maxLag + 1);
        for (let lag = 1; lag <= maxLag; lag++) {
            sum += d[lag];
            cmnd[lag] = sum > 0 ? (d[lag] * lag) / sum : 1;
        }
        let best = -1;
        for (let lag = minLag; lag <= maxLag; lag++) {
            if (cmnd[lag] < 0.15) {
                while (lag + 1 <= maxLag && cmnd[lag + 1] < cmnd[lag])
                    lag++;
                best = lag;
                break;
            }
        }
        if (best > 0)
            found.push(rate / best);
    }
    if (found.length < 20)
        return null;
    found.sort((a, b) => a - b);
    return found[Math.floor(found.length / 2)];
}
export function voiceKind(f0) {
    if (!Number.isFinite(f0) || f0 <= 0)
        return '';
    return f0 < MALE_FEMALE_SPLIT ? 'male' : 'female';
}
export function autoShift(f0, self = 'female') {
    const kind = voiceKind(f0);
    if (!kind)
        return null;
    if (kind === self)
        return 0;
    return self === 'female' ? 12 : -12;
}
export function pcm16ToFloat(buf) {
    const n = Math.floor(buf.length / 2);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++)
        out[i] = buf.readInt16LE(i * 2) / 32768;
    return out;
}
