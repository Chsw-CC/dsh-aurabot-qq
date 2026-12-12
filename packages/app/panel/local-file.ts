// 本地导入只接收文件内容。浏览器的文件名不能用作服务器路径。
export async function readLocalFile(req, readRaw, extension: RegExp) {
  if (
    req.method !== 'POST' ||
    !/^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type'] || '')
  )
    throw Error('请使用 POST JSON 请求')
  const max = 256 * 1024
  // JSON 字符串中的转义符可能将单字节字符扩展为六个字节。
  const bytes = await readRaw(req, 6 * max + 4096)
  let data
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw Error('文件内容无效，请选择 UTF-8 文本文件')
  }
  const { filename, raw } = data ?? {}
  if (
    typeof filename !== 'string' ||
    filename.length > 255 ||
    /[/\\:\x00-\x1f]/.test(filename) ||
    !extension.test(filename) ||
    !filename.replace(extension, '').trim()
  )
    throw Error('文件名或文件类型不正确')
  if (
    typeof raw !== 'string' ||
    !raw.trim() ||
    raw.includes('\0') ||
    Buffer.from(raw).toString('utf8') !== raw
  )
    throw Error('请选择非空的 UTF-8 文本文件')
  if (Buffer.byteLength(raw) > max) throw Error('文件不能超过 256 KiB')
  return { filename, raw }
}
