# 插件模板

一个内置 API 3 插件占用一个目录。`package.json` 声明模块信息，`index.ts` 导出插件入口。

```text
packages/<id>/
  index.ts       只写 name / usage / inject / Config / apply，实现放同目录其它文件
  config.ts      Schema 声明（自动渲染面板，不必写前端组件）
  package.json   name / version / aurabot.api = 3
```

`apply(ctx, config)` 里能拿到 `ctx.command`、`ctx.tool`、`ctx.middleware`、`ctx.on`、
`ctx.page`、`ctx.setInterval`、`ctx.bots`、`ctx.logger`、`ctx.llm` 等能力，
完整清单见 `packages/sdk/API.md`。
