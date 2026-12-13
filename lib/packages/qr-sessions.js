import { randomUUID } from 'node:crypto';
import QRCode from 'qrcode';
export function qrSessions(connect, failureMessage) {
    const scans = new Map();
    function cancel(id) {
        const scan = scans.get(id);
        scans.delete(id);
        scan?.stop.abort();
    }
    function start(wizard, connectAccount) {
        if (!/^[0-9a-f]{32}$/.test(wizard))
            throw Error('无效的接入请求');
        for (const [id, scan] of scans)
            if (scan.wizard === wizard)
                cancel(id);
        const id = randomUUID();
        const scan = { wizard, phase: 'starting', stop: new AbortController() };
        scans.set(id, scan);
        const deadline = AbortSignal.timeout(5 * 60_000);
        deadline.addEventListener('abort', () => cancel(id), { once: true, signal: scan.stop.signal });
        const active = () => scans.get(id) === scan && (scan.phase === 'starting' || scan.phase === 'waiting');
        let version = 0;
        const fail = () => {
            if (active()) {
                scan.phase = 'failed';
                delete scan.image;
            }
        };
        try {
            connect({
                onQrDisplayed(url) {
                    const revision = ++version;
                    void QRCode.toDataURL(url, { width: 240, margin: 4 }).then((image) => {
                        if (active() && version === revision) {
                            scan.image = image;
                            scan.phase = 'waiting';
                        }
                    }, fail);
                },
                onQrExpired() {
                    if (active()) {
                        ++version;
                        delete scan.image;
                        scan.phase = 'starting';
                    }
                },
                onFailure(error) {
                    if (!active())
                        return;
                    fail();
                    scan.message = failureMessage?.(error);
                },
                onSuccess(credentials) {
                    if (!active())
                        return;
                    const first = credentials[0];
                    if (!first?.appId || !first.appSecret)
                        return fail();
                    scan.appId = first.appId;
                    scan.credentials = { appId: first.appId, clientSecret: first.appSecret };
                    scan.phase = 'authorized';
                    delete scan.image;
                    void connectAccount(id)
                        .then((result) => {
                        if (scans.get(id) !== scan)
                            return;
                        delete scan.credentials;
                        if (result.ok)
                            scan.instance = result.instance;
                        else {
                            scan.phase = 'failed';
                            scan.message = result.message;
                        }
                    })
                        .catch(() => {
                        delete scan.credentials;
                        scan.phase = 'failed';
                        scan.message = '保存连接参数失败，请重新扫码';
                    });
                },
            }, { source: 'aurabot', displayQrCodeToConsole: false, signal: scan.stop.signal });
        }
        catch {
            fail();
        }
        return id;
    }
    return {
        start,
        cancel,
        status(id) {
            const scan = scans.get(id);
            return scan
                ? {
                    phase: scan.phase,
                    image: scan.image,
                    appId: scan.appId,
                    instance: scan.instance,
                    message: scan.message,
                }
                : { phase: 'expired' };
        },
        credentials(id, wizard) {
            const scan = scans.get(id);
            return scan?.wizard === wizard && scan.phase === 'authorized' ? scan.credentials : undefined;
        },
        dispose() {
            for (const id of scans.keys())
                cancel(id);
        },
    };
}
