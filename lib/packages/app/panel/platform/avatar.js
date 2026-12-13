import { dataDir, ensureDir } from "../../../../src/core/store/index.js";
import { statSync, existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { mimeOf } from "../../../../src/core/message/media/inspect.js";
import { join } from 'node:path';
export function registerAvatarRoutes({ http, ROOT, log }) {
    const { route, send, readBody } = http;
    const AVATAR = () => dataDir('avatar.img');
    const file = [join(ROOT, 'data', 'assets', 'dafeiyu.jpg'), join(ROOT, 'assets', 'dafeiyu.jpg')].find(p => existsSync(p));
    const portrait = file && readFileSync(file);
    const avatarInfo = () => {
        try {
            return { custom: true, at: statSync(AVATAR()).mtimeMs };
        }
        catch (error) {
            return { custom: false, at: 0 };
        }
    };
    route('/avatar', async (req, res) => {
        if (!http.query?.(req)?.default && existsSync(AVATAR())) {
            const buf = readFileSync(AVATAR());
            return send(res, 200, buf, mimeOf(buf));
        }
        if (!portrait)
            return send(res, 404, '');
        send(res, 200, portrait, 'image/jpeg');
    });
    route('/avatar/upload', async (req) => {
        const b = await readBody(req);
        const buf = Buffer.from(String(b.data || '').replace(/^data:[^,]+,/, ''), 'base64');
        if (!buf.length || buf.length > 5 * 1024 * 1024)
            return { ok: false, message: '图片太大（最多 5MB）或是空的' };
        if (!mimeOf(buf).startsWith('image/'))
            return { ok: false, message: '只支持 PNG、JPG、GIF、WebP 图片' };
        ensureDir(dataDir());
        writeFileSync(AVATAR(), buf);
        log.info('换了面板头像');
        return { ok: true, message: '头像换好了', avatar: avatarInfo() };
    });
    route('/avatar/reset', async () => {
        try {
            unlinkSync(AVATAR());
        }
        catch (error) { }
        return { ok: true, message: '恢复成默认头像了', avatar: avatarInfo() };
    });
    return { avatarInfo };
}
