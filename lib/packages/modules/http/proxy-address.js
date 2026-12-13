export function proxyAddress(input) {
    const text = input
        .trim()
        .replace(/^([a-z0-9]+)：\/\//i, '$1://')
        .replace(/^socks?:\/\//i, 'socks5h://')
        .replace(/^sock(4a?|5h?):\/\//i, 'socks$1://');
    let url;
    try {
        url = new URL(text);
    }
    catch {
        throw Error('请输入包含协议和主机的代理地址');
    }
    if (!['http:', 'https:', 'socks4:', 'socks4a:', 'socks5:', 'socks5h:'].includes(url.protocol))
        throw Error('节点协议请通过 Clash Meta 的 HTTP、SOCKS 或 mixed 端口接入');
    if (!url.hostname ||
        (url.pathname && url.pathname !== '/') ||
        url.search ||
        url.hash ||
        url.port === '0')
        throw Error('代理地址只能包含协议、凭据、主机和端口');
    try {
        decodeURIComponent(url.username);
        decodeURIComponent(url.password);
    }
    catch {
        throw Error('代理凭据的 URL 编码无效');
    }
    return url;
}
