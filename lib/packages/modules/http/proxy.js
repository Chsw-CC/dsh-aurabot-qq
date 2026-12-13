import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { SocksClient } from 'socks';
import { Agent, buildConnector, ProxyAgent } from 'undici';
import { proxyAddress } from "./proxy-address.js";
export function proxyDispatcher(address) {
    const url = proxyAddress(address);
    if (url.protocol === 'http:' || url.protocol === 'https:')
        return new ProxyAgent(url.href);
    const type = url.protocol.startsWith('socks4') ? 4 : 5;
    const remoteDns = url.protocol === 'socks4a:' || url.protocol === 'socks5h:';
    const proxy = {
        host: url.hostname.replace(/^\[|\]$/g, ''),
        port: Number(url.port || 1080),
        type,
        userId: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
    };
    const tls = buildConnector({});
    return new Agent({
        connect(options, callback) {
            async function tunnel() {
                const host = options.hostname.replace(/^\[|\]$/g, '');
                const hostname = remoteDns || isIP(host)
                    ? host
                    : (await lookup(host, { family: type === 4 ? 4 : 0 })).address;
                const port = Number(options.port || (options.protocol === 'https:' ? 443 : 80));
                const { socket } = await SocksClient.createConnection({
                    proxy,
                    command: 'connect',
                    destination: { host: hostname, port },
                    timeout: 10_000,
                });
                if (options.protocol === 'https:')
                    tls({ ...options, httpSocket: socket }, callback);
                else
                    callback(null, socket);
            }
            void tunnel().catch((error) => callback(error, null));
        },
    });
}
