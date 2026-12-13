export function buildTokenizer(vocabulary) {
    const vocab = new Map();
    vocabulary.split('\n').forEach((w, i) => {
        const t = w.replace(/\r$/, '');
        if (t || i === 0)
            vocab.set(t, i);
    });
    const cls = vocab.get('[CLS]') ?? 101;
    const sep = vocab.get('[SEP]') ?? 102;
    const unk = vocab.get('[UNK]') ?? 100;
    function clean(s) {
        let out = '';
        for (const ch of String(s ?? '').normalize('NFD')) {
            if (/[\u0300-\u036f]/.test(ch))
                continue;
            const c = ch.toLowerCase();
            if (/\s/.test(c))
                out += ' ';
            else if (/[\u4e00-\u9fff]/.test(c))
                out += ` ${c} `;
            else if (/[\p{L}\p{N}]/u.test(c))
                out += c;
            else
                out += ` ${c} `;
        }
        return out.replace(/\s+/g, ' ').trim();
    }
    function pieces(tok) {
        if (vocab.has(tok))
            return [vocab.get(tok)];
        const out = [];
        let start = 0;
        while (start < tok.length) {
            let end = tok.length;
            let hit = null;
            while (start < end) {
                const piece = (start > 0 ? '##' : '') + tok.slice(start, end);
                if (vocab.has(piece)) {
                    hit = vocab.get(piece);
                    break;
                }
                end -= 1;
            }
            if (hit == null)
                return [unk];
            out.push(hit);
            start = end;
        }
        return out;
    }
    return function encode(text, maxLen = 256) {
        const ids = [cls];
        for (const tok of clean(text).split(' ')) {
            if (!tok)
                continue;
            for (const id of pieces(tok)) {
                ids.push(id);
                if (ids.length >= maxLen - 1)
                    break;
            }
            if (ids.length >= maxLen - 1)
                break;
        }
        ids.push(sep);
        return ids;
    };
}
