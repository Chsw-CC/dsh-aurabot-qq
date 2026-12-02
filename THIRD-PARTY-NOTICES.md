# 第三方组件署名与许可（THIRD-PARTY NOTICES）

本仓库是我们的原创作品（MIT，见 LICENSE），但部分文件从下列第三方项目移植/借鉴而来。
完整致谢可在文档的[第三方声明与致谢](https://aureth-labs.github.io/dsh-aurabot-qq-docs/reference/third-party)中阅读。

## 架构与接口参考

AuraBot 的插件上下文、服务注入和生命周期管理参考了 Koishi 的架构设计。AuraBot 使用 Cordis 4 管理插件实例。 [Koishi 项目](https://github.com/koishijs/koishi) · [MIT 许可证](https://github.com/koishijs/koishi/blob/master/LICENSE)

Silk 服务的编解码接口参考了 idranme 的插件设计。[上游接口](https://github.com/idranme/koishi-plugin-silk/blob/main/src/index.ts)

## 桌宠

桌宠模块和素材都不在本仓库，署名和许可见 [dsh-aurabot-qq-mods](https://github.com/aureth-labs/dsh-aurabot-qq-mods) 的 `modules/pet/THIRD-PARTY-NOTICES.md` 和仓库 README。

## Mieksido/surfcore — 目的引擎（MIT）

- 项目：<https://github.com/Mieksido/surfcore>
- 许可：MIT
- 移植范围：`packages/modules/purpose/impl/engine/` 中的排程、素材摘要、目标假设、候选选择、提示词构建、回执解析和状态迁移等逻辑，源自该项目的 `src/purpose-engine.js`。AuraBot 在内置目的引擎插件中接入这些逻辑。

其原许可全文如下：

```text
MIT License

Copyright (c) 2026 Derpyu520 and qq-bridge / QSH contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 其他设计参考

有关 QQ 桥接、主动搭话、心情和记忆功能的设计来源，见文档的[设计参考](https://aureth-labs.github.io/dsh-aurabot-qq-docs/reference/third-party#设计参考)。
