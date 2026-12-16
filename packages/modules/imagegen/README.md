# 接入生图服务

调用方声明 `inject = ['generateImage']` 后使用 `ctx.llm.generateImage`。接入新平台时，插件在启用阶段通过 `ctx.imageProviders.register` 注册一个服务。插件自行管理地址、密钥和模型。画图服务只传递合并了画风的提示词、尺寸、参考图字节和取消信号。

下面的示例假设本地服务提供健康检查，绘图接口接收 JSON 并直接返回图片字节。请按实际接口调整请求和响应。

```js
export async function apply(ctx) {
  const base = 'http://127.0.0.1:8188'
  await ctx.imageProviders.register({
    label: '本地画图',
    referenceLimit: 2,
    async probe(signal) {
      const response = await fetch(base + '/health', { signal })
      await response.body?.cancel()
      return response.ok
    },
    async generate({ prompt, size, references, signal }) {
      const response = await fetch(base + '/draw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          size,
          images: references.map(bytes => Buffer.from(bytes).toString('base64')),
        }),
        signal,
      })
      if (!response.ok) throw Error('本地画图失败 HTTP ' + response.status)
      return new Uint8Array(await response.arrayBuffer())
    },
  })
}
```

每个插件实例可注册一项。探测必须在 10 秒内返回 true。探测失败后，检查本地服务并重新启用插件。打开「生图 → 生图服务」选择该项并保存，无需另填框架的 API Key。

参考图上限默认为 0，最大为 8。单次生成限时 180 秒，请将 signal 传递给网络请求。注册返回注销函数，停用插件时框架也会自动注销并取消在途请求。已保存的选择会保留，服务离线时不会将提示词或图片转发给其他平台。
