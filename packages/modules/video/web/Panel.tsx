import * as React from 'react'
import { Btn, Card, Row, useField } from '../../../../client/core/ui/ui.ts'
import styles from './panel.css'

// 生视频：本地脚本 / MiniMax / 自定义异步任务；确认、扩写、抽帧是三种接口通用的
function Video({ st, draft, setDraft, toast, reload }) {
  const f = useField(draft, setDraft)
  const v = draft.video || {}
  const provider = v.provider || 'local'
  const localOn = !!(draft.local && draft.local.video)
  return (
    <div className="ab-grid ab-video-panel">
      <style>{styles}</style>
      <Card
        title="生视频"
        desc="她可以按描述生成一段视频。选好接口、填好参数，然后在聊天里让她「生成一段视频：…」。生成本身很慢，做好会自动发到聊天。"
      >
        <div className="video-providers">
          {f.choices('video.provider', [
            {
              value: 'local',
              label: '本地脚本',
              desc: localOn
                ? '走本地接口 video.mjs（ComfyUI 等，已开启）'
                : '走本地接口 video.mjs（ComfyUI 等，还没开启）',
            },
            {
              value: 'minimax',
              label: 'MiniMax H3',
              desc: '云端异步任务，按秒计费',
            },
            {
              value: 'custom',
              label: '自定义接口',
              desc: '任何「创建任务 → 轮询 → 结果地址」的接口',
            },
          ])}
        </div>
        {provider === 'local' ? (
          <Row
            label="本地接口"
            hint="在「多媒体功能 → 自定义服务」开启生视频，并配置 video.mjs。"
          >
            <Btn
              small
              onClick={() =>
                toast(
                  localOn
                    ? '「生视频」本地接口已开启'
                    : '请先到「系统 → 本地接口」打开「生视频」',
                  localOn ? 'ok' : 'err',
                )
              }
            >
              {localOn ? '已开启' : '还没开启'}
            </Btn>
          </Row>
        ) : null}
        {provider === 'minimax'
          ? [
              <Row
                key="k"
                label="API Key"
                hint="MiniMax 开放平台「接口密钥」；只存在本机配置里"
              >
                {f.text('video.minimax.apiKey', {
                  size: 'wide',
                  type: 'password',
                  placeholder:
                    v.minimax && v.minimax.apiKeySet
                      ? '已保存（不改就留空）'
                      : 'sk-api-…',
                })}
              </Row>,
              <Row key="m" label="模型">
                {f.select(
                  'video.minimax.model',
                  [
                    { value: 'MiniMax-H3', label: 'H3（质量优先，支持 2K）' },
                    {
                      value: 'MiniMax-H3-Highspeed',
                      label: 'H3 Highspeed（快）',
                    },
                    { value: 'MiniMax-H3-Lite', label: 'H3 Lite（便宜）' },
                    {
                      value: 'MiniMax-H3-Max',
                      label: 'H3 Max（极速，5 秒起）',
                    },
                  ],
                  { width: 260 },
                )}
              </Row>,
              <Row key="r" label="分辨率">
                {f.select(
                  'video.minimax.resolution',
                  [
                    { value: '480P', label: '480P' },
                    { value: '768P', label: '768P' },
                    { value: '2K', label: '2K（仅 H3）' },
                  ],
                  { width: 160 },
                )}
              </Row>,
              <Row key="d" label="默认时长" hint="4~15 秒；H3 Max 5 秒起">
                {f.num('video.minimax.duration', { min: 4, max: 15 })}
              </Row>,
              <Row key="a" label="画面比例">
                {f.select(
                  'video.minimax.ratio',
                  [
                    { value: '16:9', label: '16:9' },
                    { value: '9:16', label: '9:16' },
                    { value: '4:3', label: '4:3' },
                    { value: '3:4', label: '3:4' },
                    { value: '1:1', label: '1:1' },
                    { value: '21:9', label: '21:9' },
                  ],
                  { width: 140 },
                )}
              </Row>,
              <Row
                key="b"
                label="服务地址"
                hint="国内用 api.minimax.cn；海外账号改 api.minimax.io"
              >
                {f.text('video.minimax.baseUrl', {
                  size: 'wide',
                  placeholder: 'https://api.minimax.cn',
                })}
              </Row>,
            ]
          : null}
        {provider === 'custom'
          ? [
              <Row
                key="cu"
                label="创建地址"
                hint="创建任务的地址；可用 {prompt} {seconds} {image} {reqid}"
              >
                {f.text('video.custom.createUrl', {
                  size: 'wide',
                  placeholder: 'https://api.example.com/v1/videos',
                })}
              </Row>,
              <Row key="cm" label="创建方式">
                {f.select(
                  'video.custom.createMethod',
                  [
                    { value: 'POST', label: 'POST' },
                    { value: 'GET', label: 'GET' },
                  ],
                  { width: 120 },
                )}
              </Row>,
              <Row
                key="ch"
                label="请求头"
                hint="一行一个「Key: Value」，例如 Authorization: Bearer xxx"
              >
                {f.area('video.custom.headers', {
                  size: 'wide',
                  rows: 2,
                  placeholder:
                    v.custom && v.custom.headersSet
                      ? '已保存（不改就留空）'
                      : 'Authorization: Bearer xxx',
                })}
              </Row>,
              <Row
                key="cb"
                label="请求体"
                hint="POST 时发这个 JSON；可用 {prompt} {seconds} {image} {reqid}"
              >
                {f.area('video.custom.body', {
                  size: 'wide',
                  rows: 5,
                  placeholder: '{"prompt":"{prompt}","duration":{seconds}}',
                })}
              </Row>,
              <Row
                key="ct"
                label="任务 ID 路径"
                hint="从创建结果里取任务 ID，例如 task_id 或 task.id"
              >
                {f.text('video.custom.taskIdPath', { placeholder: 'task_id' })}
              </Row>,
              <Row key="cq" label="轮询地址" hint="可用 {taskId}">
                {f.text('video.custom.queryUrl', {
                  size: 'wide',
                  placeholder: 'https://api.example.com/v1/videos/{taskId}',
                })}
              </Row>,
              <Row key="cs" label="状态路径">
                {f.text('video.custom.statusPath', { placeholder: 'status' })}
              </Row>,
              <Row
                key="cv"
                label="成功 / 失败状态值"
                hint="成功一个值，失败可逗号分隔多个"
              >
                <div className="ab-flex">
                  {f.text('video.custom.successValue', {
                    placeholder: 'succeeded',
                  })}
                  {f.text('video.custom.failValue', {
                    placeholder: 'failed,cancelled',
                  })}
                </div>
              </Row>,
              <Row
                key="cr"
                label="结果地址路径"
                hint="视频 URL 在返回 JSON 里的路径"
              >
                {f.text('video.custom.urlPath', {
                  size: 'wide',
                  placeholder: 'content.url',
                })}
              </Row>,
              <Row key="cp" label="轮询间隔（毫秒）">
                {f.num('video.custom.pollMs', {
                  min: 1000,
                  max: 60000,
                  step: 1000,
                })}
              </Row>,
            ]
          : null}
        <Row
          label="生成前先确认"
          hint="先把描述发给对方，回复「确认」才真的生成；按秒计费的接口建议开"
        >
          {f.sw('video.confirm')}
        </Row>
        <Row label="提示词扩写" hint="让模型补充分镜、主体、光线与画面风格。">
          {f.sw('video.enhance')}
        </Row>
        <Row
          label="生成后抽帧自检"
          hint="抽 4 帧看懂画面，之后聊天里她记得自己做了什么视频"
        >
          {f.sw('video.selfView')}
        </Row>
        <Row label="最长等多久（分钟）" hint="三种接口共用这一项">
          {f.num('local.videoTimeoutMin', { min: 1, max: 120 })}
        </Row>
      </Card>
    </div>
  )
}

export { Video }
