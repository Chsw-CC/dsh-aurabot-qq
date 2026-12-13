export function monthDay(input) {
    const match = /^(\d{1,2})[月./-](\d{1,2})(?:日|号)?$/.exec(input.trim());
    if (!match)
        return '';
    const [, month, day] = match.map(Number);
    if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(2000, month, 0)).getUTCDate())
        return '';
    return [month, day].map((v) => String(v).padStart(2, '0')).join('-');
}
function chineseNumber(word) {
    const digit = (s) => '零一二三四五六七八九'.indexOf(s);
    if (word.includes('十')) {
        const [tens, units] = word.split('十');
        return String((tens ? digit(tens) : 1) * 10 + (units ? digit(units) : 0));
    }
    return String(digit(word));
}
export function disclosedBirthday(text, at) {
    const raw = text
        .trim()
        .replace(/(?:[一二三]?十[一二三四五六七八九]?|[一二三四五六七八九])(?=[月日号])/g, chineseNumber);
    if (/农历|阴历|不是|如果|假设|举例|比如|假如|[“”「」"'？?]|别记|不要记|开玩笑/.test(raw))
        return '';
    const match = /^(?:我的?生日(?:是|在)?\s*(?:\d{4}年)?(\d{1,2}[月./-]\d{1,2}[日号]?)|我(?:在)?(\d{1,2}月\d{1,2}[日号])过生日)(?:[呀啊哦啦呢~！!。]|$|[，,、\s])/.exec(raw);
    if (match)
        return monthDay(match[1] || match[2]);
    if (/^(今天是?我的?生日|我今天过生日|今天我过生日)[呀啊哦啦呢~！!。\s]*$/.test(raw) && at > 0) {
        const day = new Date(at);
        return monthDay(day.getMonth() + 1 + '-' + day.getDate());
    }
    return '';
}
export function showBirthday(value) {
    if (!value || !monthDay(value))
        return '';
    const now = new Date();
    return (value +
        (value === monthDay(now.getMonth() + 1 + '-' + now.getDate())
            ? '（今天，自然聊到时可祝福）'
            : ''));
}
