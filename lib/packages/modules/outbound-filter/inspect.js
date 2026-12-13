const base64Token = /(?:base64:\/\/|data:[^;\s,]+;base64,)?([A-Za-z0-9+/_-]{4,}={0,2})/g;
const utf8 = new TextDecoder('utf-8', { fatal: true });
export function searchableText(input) {
    const fields = [input];
    for (const [, token] of input.matchAll(base64Token)) {
        if (token.length > 16384)
            continue;
        const canonical = token.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
        try {
            const binary = atob(canonical);
            if (btoa(binary).replace(/=+$/, '') !== canonical)
                continue;
            const text = utf8.decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
            if (text && !/[\u0000-\u0008\u000e-\u001f]/u.test(text))
                fields.push(text);
        }
        catch {
            continue;
        }
    }
    return fields;
}
