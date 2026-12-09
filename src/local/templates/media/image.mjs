const API = 'http://127.0.0.1:7860/sdapi/v1'
export const supportsImage = true

export default async function image({ prompt, size, image, log }) {
  const [width, height] = String(size || '1024x1024')
    .split('x')
    .map(Number)
  const r = await fetch(`${API}/${image ? 'img2img' : 'txt2img'}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      prompt,
      negative_prompt: 'lowres, bad anatomy, text, watermark',
      width,
      height,
      steps: 25,
      cfg_scale: 6,
      ...(image ? { init_images: [image], denoising_strength: 0.65 } : {}),
    }),
    signal: AbortSignal.timeout(300000),
  })
  if (!r.ok) {
    if (image && [404, 405, 415, 501].includes(r.status))
      throw new Error('这个生图服务不支持参考图')
    throw new Error(`SD WebUI 返回 ${r.status}：${(await r.text()).slice(0, 200)}`)
  }
  const j = await r.json()
  if (!j.images?.[0]) throw new Error('SD WebUI 没返回图片')
  log.info(`本地画好了：${prompt.slice(0, 30)}`)
  return { base64: j.images[0] }
}
