export default async function video({ prompt, seconds, outDir, log }) {
  log.info(`要生成视频：${prompt.slice(0, 30)}（${seconds || '默认'} 秒）`)
  throw new Error('video.mjs 还没写：照文件开头的说明接上你的视频服务')
}
