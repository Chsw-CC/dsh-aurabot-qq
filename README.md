# AuraBot · 大肥鱼

![AuraBot](data/assets/banner.svg)

AuraBot 是 DeepSeek Harness 的跨平台聊天机器人框架，提供机器人接入、人格、记忆和插件管理。

- **第一次使用** · 按[安装指南](https://aureth-labs.github.io/dsh-aurabot-qq-docs/guide/install-aurabot)启用 AuraBot，然后[接入聊天平台](https://aureth-labs.github.io/dsh-aurabot-qq-docs/guide/platforms/)。
- **开发插件** · 查阅[插件开发文档](https://aureth-labs.github.io/dsh-aurabot-qq-docs/dev/anatomy)和 [API 3 手册](packages/sdk/API.md)。
- **开发框架** · 安装 DeepSeek Harness 后，在仓库根目录运行 `pnpm install --frozen-lockfile` 和 `pnpm dev`。打开终端打印的完整登录链接，点击侧栏的 **Aurabot** 即可进入当前源码的面板。首次启动会自动构建前端。开发日志位于 `data/dev.out.log` 和 `data/dev.err.log`。
- **插件 SDK** · 推送到 `beta` 后，GitHub Actions 会自动将 SDK 源码变更同步到插件依赖的 `plugin-api-latest` 分支。

[完整文档](https://aureth-labs.github.io/dsh-aurabot-qq-docs/) · [更新记录](https://github.com/aureth-labs/dsh-aurabot-qq-docs/blob/main/CHANGELOG.md) · [English](data/README_EN.md) · [MIT 许可证](LICENSE)
