/** 诊断只显示主机和端口，保留真实请求路径及鉴权参数给连接器。 */
export function gatewayAddress(value?: string) {
  if (!value) return
  try {
    const url = new URL(value)
    if (!['ws:', 'wss:', 'http:', 'https:'].includes(url.protocol)) return
    const host = url.hostname.replace(/^\[|\]$/g, '')
    const port = Number(url.port || (url.protocol.endsWith('s:') ? 443 : 80))
    if (!host || !port) return
    return {
      host, port, ws: url.protocol.startsWith('ws'), display: url.origin,
      local: host === 'localhost' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host),
    }
  } catch {
    return
  }
}
