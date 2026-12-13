import { inflateRawSync } from 'node:zlib';
function decodeName(bytes, utf8Flag) {
    if (utf8Flag)
        return bytes.toString('utf8');
    const s = bytes.toString('utf8');
    if (!s.includes('�'))
        return s;
    try {
        return new TextDecoder('gbk').decode(bytes);
    }
    catch (error) {
        return s;
    }
}
export function readZip(buf, want = (_name) => true) {
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
        if (buf.readUInt32LE(i) === 0x06054b50) {
            eocd = i;
            break;
        }
    }
    if (eocd < 0)
        throw new Error('不是 zip 文件（或者文件不完整）');
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    const out = [];
    for (let n = 0; n < count; n++) {
        if (buf.readUInt32LE(p) !== 0x02014b50)
            throw new Error('zip 目录损坏');
        const flags = buf.readUInt16LE(p + 8);
        const method = buf.readUInt16LE(p + 10);
        const compSize = buf.readUInt32LE(p + 20);
        const nameLen = buf.readUInt16LE(p + 28);
        const extraLen = buf.readUInt16LE(p + 30);
        const commentLen = buf.readUInt16LE(p + 32);
        const local = buf.readUInt32LE(p + 42);
        const name = decodeName(buf.subarray(p + 46, p + 46 + nameLen), flags & 0x800);
        p += 46 + nameLen + extraLen + commentLen;
        if (name.endsWith('/') || !want(name))
            continue;
        if (flags & 1)
            throw new Error(`「${name}」加了密码，解不开`);
        const lNameLen = buf.readUInt16LE(local + 26);
        const lExtraLen = buf.readUInt16LE(local + 28);
        const start = local + 30 + lNameLen + lExtraLen;
        const raw = buf.subarray(start, start + compSize);
        let data;
        if (method === 0)
            data = Buffer.from(raw);
        else if (method === 8)
            data = inflateRawSync(raw);
        else
            throw new Error(`「${name}」用了不支持的压缩方式（${method}），请重新打包成普通 zip`);
        out.push({ name, data });
    }
    return out;
}
