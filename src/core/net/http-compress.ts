import { gzipSync } from 'node:zlib'

export interface EncodedResponse {
  payload: string | Buffer
  encoding: '' | 'gzip'
}

export function encodeResponse(
  body: unknown,
  type = 'application/json; charset=utf-8',
  acceptEncoding = '',
): EncodedResponse {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)
  const isJson = String(type || '').startsWith('application/json')
  if (!isJson || !/gzip/i.test(String(acceptEncoding || ''))) return { payload, encoding: '' }
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload)
  if (buf.length <= 2048) return { payload, encoding: '' }
  return { payload: gzipSync(buf), encoding: 'gzip' }
}
