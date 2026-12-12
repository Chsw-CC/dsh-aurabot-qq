# AuraBot · 大肥鱼

![AuraBot](data/assets/banner.svg)

AuraBot 是 DeepSeek Harness 的跨平台聊天机器人框架，提供机器人接入、人格、记忆和插件管理。

- **第一次使用** · 按[安装指南](https://aureth-labs.github.io/dsh-aurabot-qq-docs/guide/install-aurabot)启用 AuraBot，然后[接入聊天平台](https://aureth-labs.github.io/dsh-aurabot-qq-docs/guide/platforms/)。
- **开发插件** · 查阅[插件开发文档](https://aureth-labs.github.io/dsh-aurabot-qq-docs/dev/anatomy)和 [API 3 手册](packages/sdk/API.md)。
- **开发框架** · 安装 DeepSeek Harness 后，在仓库根目录运行 `pnpm install --frozen-lockfile` 和 `pnpm dev`。打开终端打印的完整登录链接，点击侧栏的 **Aurabot** 即可进入当前源码的面板。首次启动会自动构建前端。开发日志位于 `data/dev.out.log` 和 `data/dev.err.log`。
- **边用边开发** · 在 [GitHub 插件模板](https://github.com/aureth-labs/dsh-aurabot-qq-plugins-template) 点击 **Use this template** 创建自己的仓库。在主框架根目录另开终端，运行 `pnpm clone`，输入 GitHub 用户名和仓库名。再运行 `pnpm new weather`，按提示选择仓库，确认插件名、显示名和是否涉及独立前端。
- **调试与提交** · 编辑 `plugins/<用户名>/<仓库名>/modules/weather/src/index.ts`，独立前端入口在同插件的 `client/Panel.tsx`。运行中的 `pnpm dev` 自动加载可信仓库的源码，沿用当前配置。安全模式、手动停用和已安装的同 ID 插件优先。同一数据目录只可启动一个实例。进入插件仓库单独提交，主框架忽略 `plugins/`。
- **插件 SDK** · 本地开发直接使用仓库的类型声明和宿主接口。GitHub Actions 会将编译好的 SDK、类型声明和源码同步到 `plugin-api-latest` 分支，供独立工程使用。
- **版本更新** · 概览从 GitHub 的 `main` 和 `beta` 分支读取 `package.json`。默认跟随当前版本渠道，保留已有订阅设置。可在安全防护中切换测试版订阅。发布工作流在根包配置变更或手动触发时构建新版本，已发布的安装包可以直接下载。源码用户可在保留本地改动后使用 `git pull --ff-only` 和 `pnpm install --frozen-lockfile` 更新，再重启开发服务。

[完整文档](https://aureth-labs.github.io/dsh-aurabot-qq-docs/) · [更新记录](https://github.com/aureth-labs/dsh-aurabot-qq-docs/blob/main/CHANGELOG.md) · [English](data/README_EN.md) · [MIT 许可证](LICENSE)
