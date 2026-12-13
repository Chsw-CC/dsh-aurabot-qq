import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { typographyCss } from "../../../../src/core/config/typography.js";
const asset = (name) => readFileSync(new URL('./login/' + name, import.meta.url), 'utf8');
const formTemplate = asset('index.html')
    .replace('{{style}}', () => asset('login.css') + typographyCss(':root'))
    .replace('{{script}}', () => asset('login.mjs'));
function loginForm(nonce) {
    return formTemplate.replaceAll('{{nonce}}', nonce);
}
export function registerBrowserLogin(ctx, instanceId) {
    const connection = ctx.get?.('connection');
    if (typeof connection?.authorizeIndex !== 'function')
        return;
    ctx.effect(() => ctx.webServer.register({
        kind: 'exact',
        path: '/aurabot/login',
        handler(req, res) {
            res.setHeader('X-AuraBot-Instance', instanceId);
            if (!['GET', 'HEAD'].includes(req.method)) {
                res.writeHead(405, { Allow: 'GET, HEAD' });
                res.end();
                return;
            }
            let showForm = false;
            const authenticated = connection.authorizeIndex(req, {
                writeHead(status, headers) {
                    showForm = status === 401;
                    if (!showForm)
                        res.writeHead(status, headers);
                },
                end(body) {
                    if (!showForm) {
                        res.end(body);
                        return;
                    }
                    const nonce = randomBytes(16).toString('base64');
                    res.writeHead(401, {
                        'Content-Type': 'text/html; charset=utf-8',
                        'Cache-Control': 'no-store',
                        'Referrer-Policy': 'no-referrer',
                        'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; connect-src 'self'; style-src 'nonce-" +
                            nonce +
                            "'; script-src 'nonce-" +
                            nonce +
                            "'",
                    });
                    res.end(req.method === 'HEAD' ? undefined : loginForm(nonce));
                },
            });
            if (authenticated) {
                res.writeHead(302, {
                    Location: '/?aurabotTab=overview',
                    'Cache-Control': 'no-store',
                    'Referrer-Policy': 'no-referrer',
                });
                res.end();
            }
        },
    }), 'aurabot: 控制台登录');
}
