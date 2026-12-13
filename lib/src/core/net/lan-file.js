import { isIP } from 'node:net';
function lanHost(host) {
    const ip = host.replace(/^\[|\]$/g, '');
    if (isIP(ip) === 6)
        return /^f[cd]/i.test(ip);
    if (isIP(ip) !== 4)
        return false;
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}
export function lanFileDirectory(value) {
    const base = URL.parse(value);
    if (!base ||
        !['http:', 'https:'].includes(base.protocol) ||
        !lanHost(base.hostname) ||
        base.username ||
        base.password ||
        base.search ||
        base.hash ||
        base.pathname === '/' ||
        !/^\/(?:[\w-]+\/)*[\w-]+\/?$/.test(base.pathname))
        return;
    if (!base.pathname.endsWith('/'))
        base.pathname += '/';
    return base;
}
export function isLanFile(url, directory) {
    const base = directory && lanFileDirectory(directory);
    if (!base ||
        url.origin !== base.origin ||
        !url.pathname.startsWith(base.pathname) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash)
        return false;
    return url.pathname
        .slice(base.pathname.length)
        .split('/')
        .every((segment) => {
        try {
            return /^[\p{L}\p{N}_-][\p{L}\p{N}_. -]*$/u.test(decodeURIComponent(segment));
        }
        catch {
            return false;
        }
    });
}
export function lanFileType(buf) {
    if (buf.length < 4)
        return [];
    const start = buf.subarray(0, 12).toString('latin1');
    if (start.startsWith('\x89PNG\r\n\x1a\n'))
        return ['image/png'];
    if (buf[0] === 255 && buf[1] === 216 && buf[2] === 255)
        return ['image/jpeg'];
    if (/^GIF8[79]a/.test(start))
        return ['image/gif'];
    if (start.startsWith('RIFF') && start.slice(8) === 'WEBP')
        return ['image/webp'];
    if (start.startsWith('RIFF') && start.slice(8) === 'WAVE')
        return ['audio/wav', 'audio/x-wav', 'audio/wave'];
    if (start.startsWith('OggS'))
        return ['audio/ogg', 'video/ogg', 'application/ogg'];
    if (start.startsWith('fLaC'))
        return ['audio/flac', 'audio/x-flac'];
    if (start.startsWith('ID3') || (buf[0] === 255 && (buf[1] & 0xe6) === 0xe2))
        return ['audio/mpeg'];
    if (buf.length >= 12 && start.slice(4, 8) === 'ftyp')
        return ['video/mp4', 'audio/mp4'];
    if (start.startsWith('%PDF-'))
        return ['application/pdf'];
    if (start.startsWith('PK\x03\x04'))
        return ['application/zip'];
    return [];
}
