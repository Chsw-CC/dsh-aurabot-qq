import type { BilibiliDynamic, BilibiliVideoSubmission } from '../../sdk/types/bilibili.js'
import { DeliveryError } from '../../../src/core/bot/delivery.ts'
import { id, video } from './comments.ts'
import { creator, uploadVideo } from './video-upload.ts'

interface PublishingClient {
  requestHttp?: (url: string | URL, init?: RequestInit) => Promise<Response>
  csrf: string
  signal: AbortSignal
  json(url: string, body: string | undefined, origin: string): Promise<any>
  uploadImage(
    blob: Blob,
  ): Promise<{ image_url: string; image_width: number; image_height: number; img_size?: number }>
}

export function publishing({ requestHttp, csrf, signal, json, uploadImage }: PublishingClient) {
  async function commit<T>(
    url: string,
    origin: string,
    payload: object,
    label: string,
    receipt: (data: any) => T | undefined,
  ): Promise<T> {
    const body = JSON.stringify(payload)
    signal.throwIfAborted()
    const unknown = () => new DeliveryError(label + '结果未确认，请先在站内核对记录', 'unknown')
    const result = await json(url + '?csrf=' + encodeURIComponent(csrf), body, origin).catch(() => {
      throw unknown()
    })
    if (typeof result?.code !== 'number') throw unknown()
    if (result.code !== 0)
      throw new DeliveryError(label + '被平台拒绝（' + result.code + '）', 'rejected')
    const confirmed = receipt(result.data)
    if (!confirmed) throw unknown()
    return confirmed
  }

  async function publish({ text = '', images = [] }: BilibiliDynamic) {
    if (
      typeof text !== 'string' ||
      !Array.isArray(images) ||
      (!text.trim() && !images.length) ||
      images.length > 9 ||
      images.some((image) => !(image instanceof Blob) || !image.size)
    )
      throw Error('动态需要正文或图片，最多可附九张非空图片')
    const pics = []
    for (const image of images) {
      const data = await uploadImage(image)
      if (!data?.image_url || !data.image_width || !data.image_height)
        throw Error('B 站未确认动态图片上传')
      pics.push({
        img_src: data.image_url,
        img_width: data.image_width,
        img_height: data.image_height,
        img_size: data.img_size ?? image.size / 1024,
      })
    }
    const dyn_req = {
      scene: pics.length ? 2 : 1,
      content: { contents: [{ raw_text: text, type: 1, biz_id: '' }] },
      ...(pics.length && { pics }),
    }
    return commit(
      'https://api.bilibili.com/x/dynamic/feed/create/dyn',
      'https://t.bilibili.com',
      { dyn_req },
      '动态发布',
      (data) => {
        const dynamicId = id(data?.dyn_id_str ?? data?.dyn_id)
        if (dynamicId) return { dynamicId }
      },
    )
  }

  async function submit({
    file,
    fileName,
    title,
    tid,
    tags,
    description = '',
    ...rights
  }: BilibiliVideoSubmission) {
    if (!(file instanceof Blob) || !file.size || !fileName?.trim() || /[\\/]/.test(fileName))
      throw Error('投稿需要非空的视频文件和文件名')
    if (!title?.trim() || Array.from(title).length > 80 || !Number.isSafeInteger(tid) || tid <= 0)
      throw Error('投稿需要有效的分区 ID 和不超过 80 字的标题')
    if (
      !Array.isArray(tags) ||
      !tags.length ||
      tags.length > 10 ||
      tags.some((tag) => typeof tag !== 'string' || !tag.trim() || tag.includes(','))
    )
      throw Error('投稿需要 1 至 10 个标签，每个标签须单独传入')
    if (typeof description !== 'string' || Array.from(description).length > 2000)
      throw Error('投稿简介最多 2000 字')
    if (rights.copyright !== 1 && !(rights.copyright === 2 && rights.source?.trim()))
      throw Error('请选择自制或转载，转载稿件须提供来源')
    const tag = tags.map((value) => value.trim()).join(',')
    const part = await uploadVideo(file, fileName, signal, (url) => json(url, undefined, creator), requestHttp)
    return commit(
      creator + '/x/vu/web/add/v3',
      creator,
      {
        videos: [{ ...part, title, desc: '' }],
        title,
        tid,
        tag,
        desc: description,
        desc_format_id: 9999,
        copyright: rights.copyright,
        ...(rights.copyright === 2 && { source: rights.source }),
        dynamic: '',
        interactive: 0,
        act_reserve_create: 0,
        no_disturbance: 0,
        recreate: -1,
        no_reprint: 1,
        subtitle: { open: 0, lan: '' },
        dolby: 0,
        lossless_music: 0,
        up_selection_reply: false,
        up_close_reply: false,
        up_close_danmu: false,
        web_os: 3,
        csrf,
      },
      '视频投稿',
      (data) => {
        const aid = id(data?.aid)
        if (aid && video.test(data?.bvid)) return { aid, bvid: String(data.bvid) }
      },
    )
  }
  async function remove(dynamicId: string) {
    if (typeof dynamicId !== 'string' || !id(dynamicId)) throw Error('删除动态需要有效的动态 ID')
    await commit(
      'https://api.bilibili.com/x/dynamic/feed/operate/remove',
      'https://t.bilibili.com',
      { dyn_id_str: dynamicId },
      '动态删除',
      () => true,
    )
  }
  return { dynamics: { publish, remove }, videos: { submit } }
}
