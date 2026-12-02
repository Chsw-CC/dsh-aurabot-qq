# 配置控件验收插件

在独立的本地测试实例中，将本目录的 `index.mjs` 和 `package.json` 放进模块目录下的 `schema-controls/`，重载模块并启用「配置控件验收」。配置页由宿主读取导出的 `config` 生成。插件没有平台账号、工具或外部请求。

打开插件可以试用各个字段。切换「模式」至 advanced 会显示高级阈值。「示例文件」接受文本文件和目录。「锁定」字段保持只读。「条件值」支持直接填写数值，或按会话字段设置分支。

`review.py` 用 Playwright 和 Chrome 在 1440px、390px 两种宽度执行编辑、保存、刷新和恢复默认，会向测试实例上传示例文本并将插件配置恢复到默认值。第二个参数指定截图目录。

```sh
python test/fixtures/schema-controls/review.py http://127.0.0.1:8787 .future/schema-review
```

脚本要求传入已可直接访问控制台的本地地址。
