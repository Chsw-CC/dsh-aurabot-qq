import { Schema } from '../../../src/core/config/shape/schema.ts'

// Built-in video settings live in the root config, including the timeout shared with video.mjs.
const provider = 'video.provider'
const option = (value: string, label: string) => Schema.const(value).title(label)
const path = (label: string, hint: string) => Schema.string().title(label).description(hint)

export const config = Schema.intersect([
  Schema.object({
    [provider]: Schema.union([
      option('local', '本地脚本'), option('minimax', 'MiniMax H3'), option('custom', '自定义接口'),
    ]).role('radio').title('生成接口').description('可使用本地 video.mjs、MiniMax 云端或自定义异步任务接口。'),
  }).description('接口选择'),
  Schema.union([
    Schema.object({
      [provider]: Schema.const('local'),
      'local.video': Schema.boolean().disabled().title('本地脚本状态').description('在「自定义服务」中配置并启用 video.mjs。'),
    }).description('接口选择'),
    Schema.object({
      [provider]: Schema.const('minimax'),
      'video.minimax.apiKey': Schema.string().role('secret').title('API Key').description('MiniMax 开放平台的接口密钥，只保存在本机。'),
      'video.minimax.model': Schema.union([
        option('MiniMax-H3', 'H3（质量优先，支持 2K）'),
        option('MiniMax-H3-Highspeed', 'H3 Highspeed（快）'),
        option('MiniMax-H3-Lite', 'H3 Lite（便宜）'),
        option('MiniMax-H3-Max', 'H3 Max（极速，5 秒起）'),
      ]).title('模型'),
      'video.minimax.resolution': Schema.union(['480P', '768P', '2K']).title('分辨率').description('只有 H3 支持 2K。'),
      'video.minimax.duration': Schema.natural().min(4).max(15).title('默认时长（秒）').description('H3 Max 从 5 秒起。'),
      'video.minimax.ratio': Schema.union(['16:9', '9:16', '4:3', '3:4', '1:1', '21:9', 'adaptive']).title('画面比例'),
      'video.minimax.baseUrl': path('服务地址', '国内使用 api.minimax.cn，海外账号使用 api.minimax.io。'),
    }).description('MiniMax'),
    Schema.object({
      [provider]: Schema.const('custom'),
      'video.custom.createUrl': path('创建地址', '支持 {prompt}、{seconds}、{image} 和 {reqid}。'),
      'video.custom.createMethod': Schema.union(['POST', 'GET']).title('创建方式'),
      'video.custom.headers': Schema.string().role('textarea', { rows: [2, 6] }).title('请求头').description('每行一个 Key: Value。已保存的请求头留空保留。'),
      'video.custom.body': Schema.string().role('textarea', { rows: [3, 8] }).title('请求体').description('POST 请求的 JSON 模板，支持与创建地址相同的占位符。'),
      'video.custom.taskIdPath': path('任务 ID 路径', '从创建结果中读取，例如 task_id 或 task.id。'),
      'video.custom.queryUrl': path('轮询地址', '使用 {taskId} 填入任务 ID。'),
      'video.custom.statusPath': Schema.string().title('状态路径'),
      'video.custom.successValue': Schema.string().title('成功状态值'),
      'video.custom.failValue': Schema.string().title('失败状态值').description('多个值用逗号分隔。'),
      'video.custom.urlPath': path('结果地址路径', '视频 URL 在返回 JSON 中的路径。'),
      'video.custom.pollMs': Schema.natural().min(1000).max(60000).step(1000).title('轮询间隔（毫秒）'),
    }).description('自定义接口'),
  ]),
  Schema.object({
    'video.confirm': Schema.boolean().title('生成前先确认').description('对方回复「确认」后才开始生成，适合按秒计费的接口。'),
    'video.enhance': Schema.boolean().title('提示词扩写').description('让模型补充分镜、主体、光线与画面风格。'),
    'video.selfView': Schema.boolean().title('生成后抽帧自检').description('抽取 4 帧分析画面，供后续聊天参考。'),
    'local.videoTimeoutMin': Schema.natural().min(1).max(120).title('最长等多久（分钟）').description('三种接口共用此上限。'),
  }).description('生成设置'),
])
