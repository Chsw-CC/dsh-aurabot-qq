<div align="center">

<img src="assets/banner.svg" alt="Aurabot · 大肥鱼" width="100%" />

**住在聊天平台里的 AI 伙伴「大肥鱼」· DeepSeek Harness 插件**

有人格、有心情、有记忆；能聊天、看图、发语音、发表情、唱歌。QQ 空间日记和 B 站浏览可从插件市场安装。

[English](README_EN.md) · **简体中文**

[![release](https://img.shields.io/github/v/release/aureth-labs/dsh-aurabot-qq?include_prereleases&label=release&color=4a7dff)](https://github.com/aureth-labs/dsh-aurabot-qq/releases)
[![license](https://img.shields.io/github/license/aureth-labs/dsh-aurabot-qq?color=3fb950)](LICENSE)
[![DSH plugin](https://img.shields.io/badge/DeepSeek%20Harness-plugin-6a5acd)](https://github.com/deepseek-ai/deepseek-harness)
[![QQ](https://img.shields.io/badge/QQ-OneBot%20v11-12b7f5)](https://github.com/botuniverse/onebot-11)
[![stars](https://img.shields.io/github/stars/aureth-labs/dsh-aurabot-qq?color=f5b301)](https://github.com/aureth-labs/dsh-aurabot-qq/stargazers)

</div>

## 这是什么

把 DeepSeek Harness 里的 AI 接进聊天平台：独立人格、记得住聊天细节、能接梗、发语音、唱歌、写空间。

框架本体是 **v2 内核 + 插件**：

- 消息统一走 `command → middleware → llm` 三段管线
- 平台差异全部交给适配器，内核只认元素树（与 Satori 对齐）
- 每项能力都是插件，注册的东西随插件卸载自动回收
- 前端是 DSH 的 React 面板，日志、插件、机器人都在里面管

```text
平台 ⇄ 适配器 ⇄ 管线（指令 / 中间件 / 模型）⇄ 插件
                                   ├─ 人格 · 心情 · 记忆
                                   └─ DSH 面板
```

## 快速开始

```bash
pnpm install
pnpm run build        # src → lib，client → dist
pnpm run dev          # 开发期：DSH 直接加载后端 TypeScript，面板增量构建
```

在 DSH 里启用 AuraBot，打开「概览 → 添加机器人」。接入 QQ 官方机器人时，选择「QQ → QQ 官方开放平台 → 手机 QQ 扫码」，用手机 QQ 扫码并确认授权。已有 AppID 和 AppSecret 也可以选择「手动填写凭据」。扫码授权后 AuraBot 立即连接 QQ 网关。填写凭据的适配器在点击「连接并继续」后开始连接，这时可以继续选人格。机器人上线后，向导才会生成私聊绑定主人的验证码。QQ 官方机器人的新实例使用 AppID 命名。

使用 OneBot 的账号在同一向导里选择 OneBot v11，填写网关提供的连接地址和机器人 QQ 号。

## 聊天沙盒

不想先接 QQ 就用沙盒：内置的本地 Satori 服务 + 网页聊天室，出厂即开。

面板侧栏「聊天沙盒」直接打开，或在浏览器访问 `http://127.0.0.1:5140/`。
发一条消息，管线、插件、模型、回复全链路都会真实跑一遍。

## 目录

```text
src/                 内核：管线、消息、配置、存储、DSH 桥
packages/            内置插件：每个能力一个包
packages/adapters/   适配器：qq/{onebot-v11,qq-official}、satori
client/              面板前端（TS，打包成 dist/client.js）
lib/  dist/          构建产物，不进仓库
index.mjs            插件入口，只加载 lib/packages/app/index.js
```

### 本机数据目录

AuraBot v2 的数据根目录是 `~/.dsh/plugins-data/aurabot/v2/`。自定义 `AURABOT_DATA_DIR` 时也会在指定目录下使用 `v2/`；路径已以 `v2` 结尾时直接使用。首次升级会复制带旧 v2 布局标记的配置、数据、日志和映射表，原目录保留供回退。

| 目录 | 内容 |
| --- | --- |
| `config/` | 全局设置在 `global.json`，插件的配置和启停状态在各自的 `plugin-*.json`。保存时只替换有变化的文件。 |
| `data/` | `framework/` 存框架数据，`plugins/` 存插件实例数据，`modules/` 存已安装的插件，`homes/` 是插件工作目录。 |
| `logs/` | 根目录放运行日志，`chat/` 和 `personas/<人格>/chat/` 放聊天流水，`audit/` 放审计日志。 |
| `mappings/` | `sessions.json` 及 `personas/<人格>/sessions.json` 保存平台会话与 Harness 会话的对应关系。 |

备份功能会把同一时刻的配置合成为归档中的 `data/config.json`，也可以恢复旧版备份。

## 自己写插件

在数据目录的 `data/modules/hello/index.ts` 写一个插件。用户在当前会话输入 `/hello`，就能收到 Schema 配置的问候语。

```ts
import { Schema, type Ctx } from '@aurabot/plugin-api'

export const name = 'hello'
export const config = Schema.object({ greeting: Schema.string().default('你好呀') })

export function apply(ctx: Ctx) {
  ctx.command('hello').action(({ session }) => session.send(ctx.config.greeting))
}
```

保存同包的 TypeScript 源文件时，宿主会释放旧实例并重新加载。单文件 ESM 小工具可以放在 `data/modules/<id>.mjs`。市场发行包带有 `package.json`、JS 入口和平台声明。开发接口与示例见 [插件 SDK](packages/sdk/API.md)。

## 开发

Windows 一键开发：双击仓库根目录的 `start-dev.bat`。首次启动会显示检测到的 DeepSeek Harness 版本和入口路径；按回车确认，也可以粘贴安装目录并重新确认。下次双击会沿用已确认的路径，同时启动 Harness、AuraBot 后端热重载和前端编译监听，并打开 8787 的登录页面。若旧实例占用端口，先正常退出再双击。更换安装目录可运行 `start-dev.bat --configure`。

```bash
pnpm run dev          # 同时启动 DSH 和面板监听；优先使用 8787
pnpm run dev:client   # 已经打开 DSH 时，在当前源码仓库单独启动编译监听
pnpm run start        # 生产模式：起 DSH，插件走 lib/（编译产物）
pnpm run check        # tsc 两套配置 + 生命周期检查，和 VS Code 报错一致
pnpm run build
pnpm test             # 分域跑，别全量并发，会卡机器
```

- 通过桌面或 BAT 启动 Harness 后，如果只改面板，请确认 Web 配置加载的是当前源码仓库，另开终端运行 `pnpm run dev:client`。保存 `client/tabs/about/Panel.tsx` 等文件后，监听终端会打印 `[dev] dist/client.js 已更新`，宿主会通知已打开的页面重载。
- `pnpm run dev` 还会设置 `AURABOT_DEV=1` 并启用后端源码监听，入口为 `dev.mjs`。`pnpm run start` 使用编译后的 `lib/`。打开本次启动输出的完整登录链接；若要继续使用 8787，先正常退出占用它的旧实例。详见[开发环境与热重载排查](https://aureth-labs.github.io/dsh-aurabot-qq-docs/dev/develop-framework)。
- 端口用 `DSH_PORT` 改，默认 8787；找不到 DSH 时用 `DSH_BIN` 指向 `.../@deepseek-ai/dsh/lib/bin.js`
- 调试输出走 `ctx.logger.debug`，只在面板打开「调试模式」时出现
- 日志文件在数据目录的 `logs/`，面板「日志」页可按文件查看

## 安全默认

- **总开关默认关**：不手动打开，真实平台一句话都不会发
- 沙盒是本地平台，不受总开关限制
- 群聊、非主人会话默认没有本机工具；敏感操作要「这一轮说话的人全是主人」才放行

## 反馈

问题直接开 issue：<https://github.com/aureth-labs/dsh-aurabot-qq/issues>

## License

[MIT](LICENSE)。项目的架构参考、代码与素材署名见[第三方声明与致谢](https://aureth-labs.github.io/dsh-aurabot-qq-docs/reference/third-party)。仓库随附[许可声明](THIRD-PARTY-NOTICES.md)。

### 发布插件 SDK

递增 `packages/sdk/package.json` 的版本，安装框架开发依赖后运行 `pnpm run publish:sdk`。该命令把同一份 SDK 源码同时发布到固定版本标签和 `plugin-api-latest` 分支。插件在 `devDependencies` 中使用 `github:aureth-labs/dsh-aurabot-qq-v2#plugin-api-latest`。
