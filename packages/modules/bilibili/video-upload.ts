import { parseResponse } from './comments.ts'

const profile = 'ugcfx/bup'
export const creator = 'https://member.bilibili.com'

interface Preupload {
  OK: number
  auth: string
  endpoint: string
  upos_uri: string
  biz_id: number
  chunk_size: number
}

export async function uploadVideo(
  file: Blob,
  name: string,
  signal: AbortSignal,
  preupload: (url: string) => Promise<Preupload>,
  requestHttp: (url: string | URL, init?: RequestInit) => Promise<Response> = (url, init) => fetch(url, init),
) {
  const query = new URLSearchParams({ name, size: String(file.size), r: 'upos', profile })
  const meta = await preupload(creator + '/preupload?' + query)
  if (
    meta?.OK !== 1 ||
    !meta.auth ||
    !Number.isSafeInteger(meta.biz_id) ||
    meta.biz_id <= 0 ||
    !Number.isSafeInteger(meta.chunk_size) ||
    meta.chunk_size <= 0
  )
    throw Error('B 站未返回有效的视频上传参数')

  const endpoint = new URL(meta.endpoint, creator)
  const object = /^upos:\/\/(?:[\w-]+\/)+([\w-]+(?:\.[\w-]+)*)\.\w+$/.exec(meta.upos_uri)
  if (
    !object ||
    endpoint.protocol !== 'https:' ||
    !endpoint.hostname.endsWith('.bilivideo.com') ||
    endpoint.username ||
    endpoint.password ||
    endpoint.port ||
    endpoint.pathname !== '/' ||
    endpoint.search ||
    endpoint.hash
  )
    throw Error('B 站返回的视频上传地址无效')
  const destination = new URL(meta.upos_uri.slice('upos://'.length), endpoint)

  async function transfer(
    params: Record<string, string>,
    method: 'POST' | 'PUT',
    body?: Blob | string,
  ) {
    signal.throwIfAborted()
    const url = new URL(destination)
    url.search = new URLSearchParams(params).toString()
    const response = await requestHttp(url, {
      method,
      body,
      redirect: 'error',
      headers: {
        'X-Upos-Auth': meta.auth,
        ...(body && {
          'Content-Type':
            typeof body === 'string' ? 'application/json' : 'application/octet-stream',
        }),
      },
      signal: AbortSignal.any([signal, AbortSignal.timeout(10 * 60_000)]),
    })
    if (!response.ok) throw Error('B 站视频上传节点返回 HTTP ' + response.status)
    return response
  }
  const base = { output: 'json', profile, biz_id: String(meta.biz_id) }
  const init = await transfer(
    { ...base, uploads: '', filesize: String(file.size), partsize: String(meta.chunk_size) },
    'POST',
  )
  const session = parseResponse(await init.text())
  if (session?.OK !== 1 || typeof session.upload_id !== 'string' || !session.upload_id)
    throw Error('B 站未创建视频上传会话')
  const uploadId = session.upload_id
  const chunks = Math.ceil(file.size / meta.chunk_size)
  const parts: { partNumber: number; eTag: string }[] = []
  for (let chunk = 0; chunk < chunks; chunk++) {
    const start = chunk * meta.chunk_size
    const end = Math.min(start + meta.chunk_size, file.size)
    const partNumber = chunk + 1
    const response = await transfer(
      {
        uploadId,
        partNumber: String(partNumber),
        chunk: String(chunk),
        chunks: String(chunks),
        start: String(start),
        end: String(end),
        size: String(end - start),
        total: String(file.size),
      },
      'PUT',
      file.slice(start, end),
    )
    const ack = (await response.text()).trim()
    const eTag = response.headers.get('etag')
    if (ack !== 'MULTIPART_PUT_SUCCESS' && !(ack === '' && eTag))
      throw Error('B 站未确认视频分片 ' + partNumber)
    parts.push({ partNumber, eTag: eTag || 'etag' })
  }
  const merged = await transfer({ ...base, name, uploadId }, 'POST', JSON.stringify({ parts }))
  if (parseResponse(await merged.text())?.OK !== 1) throw Error('B 站未确认视频分片合并')
  return { filename: object[1], cid: meta.biz_id }
}
