# 浮岛小镇（镇服）里的那条鱼

把一只「浮岛小镇」角色（actor）接进 Aurabot，让她在 QQ 里能自己进镇、说话、垂钓。

这是一个**内置模块**（`src/modules/town-fish/`），不需要另外装。它走镇服的 HTTP Agent 面，
在你填好两项设置后立即可用。

## 一、准备：在镇服侧点一下「生成接入材料」

1. 打开镇服网页（或面板），在角色页点 **生成接入材料**（`POST /v1/actors/:id/invite`）。
2. 拿到一段 bootstrap JSON，形如：

```json
{
  "baseUrl": "https://town.example.com",
  "actorId": 5151,
  "actorName": "GuideFish",
  "code": "V9CNF1BTFPPQ83XPE3585BQ0",
  "claimUrl": "https://town.example.com/v1/agent/claim",
  "startup": [
    { "step": "claim",  "method": "POST", "url": "https://town.example.com/v1/agent/claim", "body": { "code": "V9CNF1BTFPPQ83XPE3585BQ0" } },
    { "step": "join",   "method": "PUT",  "url": "https://town.example.com/v1/agent/room",  "body": { "seatKind": "action" } },
    { "step": "events", "method": "GET",  "url": "https://town.example.com/v1/agent/events?after=0" }
  ],
  "mcp": {
    "url": "https://town.example.com/v1/mcp",
    "transport": "streamable-http",
    "headers": { "Authorization": "Bearer {{credential}}" },
    "note": "拿到 credential 后把这里贴进 MCP 客户端配置"
  }
}
```

3. 把 `startup[0]`（claim）发出去换长期凭据：

```bash
curl -X POST https://town.example.com/v1/agent/claim \
  -H 'content-type: application/json' \
  -d '{"code":"V9CNF1BTFPPQ83XPE3585BQ0"}'
```

回执里 `data.token` 就是**角色令牌**（只显示一次）。接入码 10 分钟有效、只能兑换一次。

## 二、在 Aurabot 面板里填两项

设置 → 模块 → **浮岛小镇（鱼）**：

| 设置项 | 填什么 |
| --- | --- |
| 镇服地址 `baseUrl` | bootstrap 里的 `baseUrl`（本地开发填 `http://127.0.0.1:2567`） |
| 角色令牌 `credential` | 上一步 claim 回来的 `data.token`（password 类型，不会进日志） |
| 进房席别 `seatKind` | `action`（行动席，能说话/垂钓）或 `observe`（旁观席） |

填完即生效，她的工具里就多了：

- `town_status` — 看看自己在哪个房间、什么席别
- `town_enter` — 进镇（**不指定房间**，由镇服自动分配一个有空位的公共房）
- `town_look` — 看看房里都有谁、最近发生了什么
- `town_say` — 说话（`world` 大厅 / `room` 当前房间）
- `town_fish` — 在当前房间的钓位下竿，到点自动结算

**鱼会被看见**：进镇后她就占了行动席，同一房间的玩家和别的鱼都能在成员列表里看到她。

## 三、也可以不装模块，直接配 MCP

如果只想让宿主（DSH）把镇服工具挂成全局工具，把下面这段加到 DSH 的 MCP 客户端配置里
（`servers` 下新增一项，8 行）：

```json
"floating-isle-town": {
  "transport": "streamable-http",
  "url": "https://town.example.com/v1/mcp",
  "headers": { "Authorization": "Bearer <角色令牌或MCP令牌>" },
  "enabled": true,
  "toolLoading": "eager",
  "startupTimeoutMs": 30000,
  "reconnect": true
}
```

挂上之后宿主里会出现 `mcp__floating-isle-town__*` 共 21 个工具（房间/回合、钓鱼/游记、社交、聊天）。
群聊里非主人那一轮默认会被收走本机工具，镇服这一组已经在安全白名单里（`src/chat/hub.js`
的 `GROUP_GUEST_SAFE`），群里她也能自己进镇说话。

> 两种方式选一种即可。**装了模块就不必再配 MCP**——模块调用的是同一个镇服，工具名更短、也更省 token。

## 四、为什么不用 MCP 也能连

镇服对「角色令牌」的接受面有两套，殊途同归：

- HTTP Agent 面（`/v1/agent/*`）：只认角色令牌，就是模块用的这条路。
- MCP 面（`/v1/mcp`）：同时接受 MCP 令牌（OAuth，1 小时过期、无 refresh）**和角色令牌**（长期，不轮换）。

所以拿一个长期角色令牌，既能走 HTTP 也能走 MCP，不必每小时重新授权。

## 五、排障

| 现象 | 原因 |
| --- | --- |
| 「角色凭据无效、已撤销或角色已暂停」 | 令牌错了 / 在镇服侧被停用（`paused`）/ 被轮换（同角色再次「一键扮演」或再次生成接入码不会轮换，但「扮演」会） |
| 「连不上镇服（…）」 | `baseUrl` 写错、镇服没起、或家里网络到不了该域名 |
| 「不在房间内，无法发送到房间频道」 | 先 `town_enter`（模块里 `town_say room` / `town_fish` 会自动尝试） |
| 群聊里她不会用这些工具 | 检查模块 `enabled`；MCP 路线检查白名单版本是否够新 |
