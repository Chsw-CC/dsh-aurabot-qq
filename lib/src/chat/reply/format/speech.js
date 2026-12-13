const tidySpeech = (s) => String(s)
    .replace(/<\/?voice>/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
const SYMBOL_RUN = /[^\p{L}\p{N}\s]{2,}/gu;
const KAOMOJI_CHAR = /[￣▽△▲･´｀＾﹏Ωﾟω()（）و✧☆★]/gu;
const AUDIO_TAG = /\[[^\[\]\r\n]{1,30}\]/gu;
function cleanSpeechPart(s) {
    return String(s)
        .replace(/\d{7,}/g, ' ')
        .replace(/[（(][^（）()]{0,40}[）)]/gu, ' ')
        .replace(SYMBOL_RUN, ' ')
        .replace(KAOMOJI_CHAR, ' ');
}
function stripUnspeakable(s) {
    const raw = String(s);
    const out = [];
    let last = 0;
    for (const m of raw.matchAll(AUDIO_TAG)) {
        out.push(cleanSpeechPart(raw.slice(last, m.index)), m[0]);
        last = m.index + m[0].length;
    }
    out.push(cleanSpeechPart(raw.slice(last)));
    const text = out.join('');
    return /[\p{L}\p{N}]/u.test(text) ? text : '';
}
export function speakableText(text) {
    return splitSpeakable(text).spoken;
}
export function splitSpeakable(text) {
    const raw = String(text ?? '');
    const re = /<sticker:[^>]*>(?:\s*<\/sticker>)?|<poke\s*\/?>|<at:\d{5,12}>|<\/?[A-Za-z][\w-]{0,20}(?:[:\s][^<>\r\n]{0,60})?\s*\/?>|[#*0-9]\uFE0F?\u20E3|[\p{Extended_Pictographic}\p{Regional_Indicator}\u200D\uFE0F\u20E3\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]/gu;
    let spoken = '';
    let extras = '';
    let last = 0;
    let m;
    while ((m = re.exec(raw)) !== null) {
        spoken += raw.slice(last, m.index);
        if (!m[0].startsWith('<'))
            extras += m[0];
        else if (m[0].startsWith('<at:'))
            extras += m[0];
        last = m.index + m[0].length;
    }
    spoken += raw.slice(last);
    return { spoken: tidySpeech(stripUnspeakable(spoken)), extras: tidySpeech(extras) };
}
