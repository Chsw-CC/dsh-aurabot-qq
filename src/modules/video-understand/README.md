# 视频理解（video-understand）

可复用的「视频理解基础模块」。其他模块通过模块机制调用：

```js
const vu = api.use('video-understand')
const result = await vu.understand('BV1xx411c7mD') // 也支持本地路径 / 公网 URL / QQ语音条
```

三条主力路线，自动路由、逐层降级：

1. **字幕提取**（仅 B站视频，零模型开销）
2. **ASR 语音识别**（无字幕时；ffmpeg 抽音轨 → 16kHz 单声道 WAV → 识别）
3. **抽帧 + 视觉模型**（显式要求 / 关键词命中 / 完全没拿到文字时兜底）

开启「整段视频理解」后，抖音和 B 站会优先用「看视频模型」看整段视频。该项默认跟随聊天模型。请求失败或超出时长上限时，两站会回退到截图。整段视频可能按时长计费。

## 接口签名

| 接口 | 签名 | 说明 |
| --- | --- | --- |
| `understand` | `understand(input, options?) → Promise<result>` | 完整理解一个视频。全部路线失败时抛错（`e.code='NO_RESULT'`，带 `e.tried`） |
| `canWatchNative` | `canWatchNative(durationSec) → Promise<boolean>` | 核对开关、时长及当前 DSH 线路的视频输入能力 |
| `nativeDownloadLimit` | `nativeDownloadLimit() → number` | 下载本地原片的字节上限，采用 `maxSizeMB`，最高 1 GiB |
| `supports` | `supports(input) → { input, routes: [{ route, ok, reason }] }` | 同步、零网络开销，返回该输入可走的路线与原因 |
| `estimate` | `estimate(input, options?) → Promise<{ route, estimatedTokens, time, note }>` | 预计路线 / token 区间 / 耗时档位（只给档位，不伪精确）。注意：对 B 站输入会联网拉 view 元数据，对直链 URL 会 probeMedia 探测（其余情况零网络）；内网地址会被 SSRF 校验拒绝 |
| `status` | `status() → { enabled, ffmpeg, cache, channels, lastError }` | 运行状态：ffmpeg、缓存命中数、DSH 线路状态、最近错误 |
| `clearCache` | `clearCache() → { ok }` | 清空结果缓存与帧文件 |

**input** 支持四种形态：

| 形态 | 例子 | 说明 |
| --- | --- | --- |
| B站 | `'BV1xx411c7mD'` / `'https://www.bilibili.com/video/BV...'` / b23.tv 短链 | 走字幕 → ASR → 抽帧 |
| 本地文件 | `'D:/videos/demo.mp4'` 或 `{ path: '...' }` | 走 ASR → 抽帧 |
| 公网 URL | `'https://example.com/demo.mp4'` 或 `{ url: '...' }` | 走 ASR → 抽帧（带 SSRF 防护，拒绝内网地址） |
| QQ语音条 | `{ messageId: 123456 }` | 走 QQ 服务端转写（fetch_ptt_text），仅限语音消息 |

**options**（均可选）：

| 键 | 类型 | 说明 |
| --- | --- | --- |
| `needsVisual` | boolean | 强制走抽帧+视觉路线 |
| `saveFrames` | boolean | 把抽出的帧存到 `modules-data/video-understand/frames/<缓存key>/` 并在结果里返回路径 |
| `native` | boolean | 允许本次向所选的 DSH 视频线路传入整段视频，需开启 `nativeEnabled` |
| `language` | string | ASR 语言提示（如 `'zh'`） |
| `prompt` | string | 原生视频 API 的提示词 |
| `signal` | AbortSignal | 取消信号 |

**result** 结构：

```js
{
  input:   { kind: 'bilibili'|'local'|'url'|'qq-voice', raw },
  meta:    { durationSec, sizeBytes, mime, platform, title, sourceUrl },  // 取不到的字段为 null
  transcript: { text, source: 'subtitle'|'asr'|'native'|null, language, segments },
  visual:  { description, frames: [{ tSec, path }] },   // frames 仅 saveFrames=true 时有内容
  events:  [],   // 结构预留，当前恒为空数组（时间线事件填充属后续版本）
  route:   { chosen: 'subtitle+frames', tried: [{ route, ok, note?, ms? }], fallbackReason },
  cost:    { estimatedTokens, actualTokens, note },
  cachedAt: '2026-01-01T00:00:00.000Z',                 // 缓存命中时才有
}
```

## DSH 线路

- 在「系统 → 模型 → 看视频模型」选择一条 DSH 线路。模型线路需支持通过 Chat Completions 发送 `video_url`。可用模型行的标记来自目录声明，点「测看图」或「测看视频」可核对该线路是否正确识别测试素材。
- 抽帧使用现有的 DSH 识图配置，语音转写使用 DSH「语音输入」。
- 发送前检查实际 JSON 请求体，包含 Base64、提示词和模型字段，上限为 60 MiB。本地 MP4 超限时用 ffmpeg 压缩整段，保留原片时长及已有音轨，再核对发送体积。压缩失败或线路拒收时，调用方可回退到截图。路线记录见 `route.tried`。

## 配置项

「系统 → 模型 → 整段视频理解」提供整段理解开关和时长上限。模块配置保存在 `config.ext['video-understand']`。

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 模块开关（只在被调用时工作） |
| `maxDurationSec` | `7200` | 时长上限（秒）。超过上限时跳过整段请求，抖音和 B 站回退到截图。0 不限，空值使用默认上限。 |
| `maxSizeMB` | `1024` | 本地文件大小上限（MB） |
| `preferSubtitle` | `true` | 优先 B站字幕 |
| `preferAsr` | `true` | 无字幕时走 ASR |
| `autoVisual` | `true` | 完全没拿到文字时自动抽帧兜底 |
| `visualKeywords` | `''` | 标题/作者命中关键词时自动抽帧，逗号分隔 |
| `visualPrompt` | `''` | 自定义画面描述提示词 |
| `visualMaxTokens` | `1000` | 描述最大 token |
| `asrLanguage` | `''` | 识别语言提示，留空自动 |
| `frameCount` | `6` | 抽帧数（1~12） |
| `frameWidth` | `512` | 帧宽（像素） |
| `nativeEnabled` | `false` | 使用「看视频模型」理解整段视频 |
| `cacheEnabled` | `true` | 结果缓存（命中免重复付费） |
| `cacheTtlHours` | `168` | 缓存有效期（小时） |
| `cacheMaxEntries` | `200` | 缓存条数上限，超出淘汰最旧 |

## 缓存

- 位置：`plugins-data/aurabot/modules-data/video-understand/cache/`（结果 JSON）与 `frames/`（帧文件，仅 `saveFrames` 时产生）
- key = 输入指纹（BV号+分P / URL 去跟踪参数 / 本地文件 mtime+size / messageId）+ 有影响的 options 子集
- 命中直接返回（带 `cachedAt` 字段），**不重复调用任何模型**；字幕命中时也不再调 ASR/视觉
- 面板/模块可调 `clearCache()` 清空

## 依赖

- **ffmpeg**（ASR 与抽帧必需）：读 `config.bili.ffmpegPath`，没有则在 PATH 与常见安装位查找——与「B站助手」共用同一配置，配一次即可
- DSH「语音输入」插件用于转写，DSH 的图片输入能力用于抽帧识图。

## HTTP 接口

内置模块路由前缀为空：

- `GET /aurabot/api/video-understand/status` — 运行状态
- `POST /aurabot/api/video-understand/clear-cache` — 清缓存

## 已知边界（遗留）

- B站 FLV 分段（durl）老视频不支持抽帧/ASR（DASH 正常）；YouTube 等站外平台需自行先用 yt-dlp 落地成本地文件再传入
- 整段路线支持公网视频直链和不超过 60 MB 的本地视频文件。B 站助手先把可用流封装成本地 MP4。分段视频使用截图回退。
