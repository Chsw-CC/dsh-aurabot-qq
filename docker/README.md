# 在 Docker 中使用和测试 AuraBot V2

AuraBot 由 DeepSeek Harness（DSH）加载。这里的镜像用于构建插件、运行模拟收发测试。日常运行时，在已有 DSH 容器内安装插件，另起 OneBot 网关即可。

- 把 DSH 和网关接入同一个 Docker 网络。假设网关服务叫 `onebot`，容器内正向 WebSocket 端口是 `3001`，面板应填 `ws://onebot:3001`。网关需监听容器网络接口，令牌在面板里单独填写。`127.0.0.1` 只通向 DSH 容器自身。依赖桌面 QQ 的内置托管方式留给本机使用。
- 给 DSH 容器设置 `AURABOT_DATA_DIR=/data/aurabot`，挂载可写的持久卷到 `/data/aurabot`。V2 在下面的 `v2` 目录保存配置和数据。DSH 本身的安装与会话目录也要按宿主要求持久化。
- 跨容器发图片请用自动或上传模式。自动模式会向远程网关直接上传图片。只有两边挂载了相同路径时，才适合手动选择文件路径模式。
- 在 DSH 容器内安装 FFmpeg，语音服务使用容器可访问的地址。连接诊断会分别检查网关端口以及登录状态，端口可达后仍需确认已登录目标 QQ。

在仓库根目录执行以下命令即可验证构建、网关诊断、模拟 OneBot、旧配置迁移、识图、SILK 和会话归档。测试使用临时目录和模拟账号，无需提供个人令牌。

```sh
docker build -f docker/Dockerfile.test -t aurabot-check .
docker run --rm --hostname aurabot-check aurabot-check
```
