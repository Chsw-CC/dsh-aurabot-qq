export async function validGithubFile(response, url) {
    if (!response.ok || response.status === 206 || !response.body)
        throw Error('GitHub 文件下载失败，HTTP ' + response.status);
    const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const htmlFile = /\.x?html?$/i.test(url.pathname);
    if (!htmlFile && (type === 'text/html' || type === 'application/xhtml+xml'))
        throw Error('下载线路返回了网页');
    const zipFile = /\.zip$/i.test(url.pathname) ||
        (url.hostname === 'codeload.github.com' &&
            /^\/[^/]+\/[^/]+\/(?:legacy\.)?zip\//.test(url.pathname));
    const jsonFile = /\.json$/i.test(url.pathname);
    const jsonType = type === 'application/json' || type.endsWith('+json');
    if (jsonType &&
        !jsonFile &&
        /\.(?:zip|gz|tgz|exe|onnx|bin|png|webp|gif|jpe?g|mp[34]|pdf|wasm)$/i.test(url.pathname))
        throw Error('下载线路返回了 JSON，和请求的文件格式不符');
    const copy = response.clone();
    const declaredLength = response.headers.has('content-encoding')
        ? null
        : response.headers.get('content-length');
    const checkLength = (length) => {
        if (declaredLength !== null && Number(declaredLength) !== length)
            throw Error('下载的文件不完整');
    };
    if (!zipFile && (jsonFile || jsonType)) {
        const bytes = await copy.arrayBuffer();
        checkLength(bytes.byteLength);
        JSON.parse(new TextDecoder().decode(bytes));
        return response;
    }
    const prefix = Buffer.alloc(512);
    let size = 0;
    const reader = copy.body.getReader();
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done)
                break;
            if (size < prefix.length) {
                prefix.set(value.subarray(0, prefix.length - size), size);
                const start = prefix
                    .subarray(0, Math.min(prefix.length, size + value.length))
                    .toString('utf8')
                    .trimStart();
                if (!htmlFile && /^(?:<!doctype\s+html\b|<html\b|<head\b|<body\b)/i.test(start))
                    throw Error('下载线路返回了网页');
            }
            size += value.length;
        }
    }
    finally {
        reader.releaseLock();
    }
    if (!size ||
        (type.startsWith('text/') &&
            size <= prefix.length &&
            !prefix.subarray(0, size).toString().trim()))
        throw Error('下载线路返回了空文件');
    checkLength(size);
    if (zipFile && ![0x504b0304, 0x504b0506, 0x504b0708].includes(prefix.readUInt32BE(0)))
        throw Error('下载内容不是 ZIP 文件');
    return response;
}
