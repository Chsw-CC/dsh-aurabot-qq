# Koishi Bot、Session 与平台事件迁移核对

2026-12-01。以用户提供的本地 Koishi 中文文档为准，核对 AuraBot 主仓库 beta 工作树（HEAD `4230810c`，含已有未提交的 Satori 修改）、发布给插件的 SDK、四个内置平台适配器、沙盒的 Satori 服务端，以及官方社区 QQ 工具箱。以下核对表保留迁移前的状态。

**实施进展（2026-12-02）**　内核已提供 `editMessage`、`deleteMessage`、实例能力查询和登录生命周期事件。适配器按平台能力实现具体方法。调用未实现的编辑或撤回时，宿主记录实例和方法，调用方收到 `UnsupportedApiError`。当前调用方式见 [SDK 接口手册](packages/sdk/API.md)。

**迁移前的结论。** 撤回已有多平台实现。编辑已有两种适配器实现，公共方法名和返回值与 Koishi 有差异。OneBot 能区分申请、获邀和实际入群；审批仍依赖平台原生接口。最大的框架缺口是登录资源、登录生命周期事件，以及插件区分“适配器支持该方法”和“继承了基类抛错方法”的手段。

## 核对依据

- Koishi 文档根目录为 `E:\download\Windowsdownload\software_apps_downloads\NeatDownload\koishi-docs-main\docs-main`。清单取自 `zh-CN/api/core/{bot,session,events}.md` 和 `zh-CN/api/resources/{login,message,user,guild,member,role,channel,reaction,interaction}.md`。资源章节共列出 42 个 Bot 方法。本文核对平台资源事件；命令解析、服务热加载等框架内部钩子属于另一份接口清单。
- 插件可见面见 [Bot SDK](packages/sdk/types/bot.d.ts)、[Session SDK](packages/sdk/types/session.d.ts)。实现见 [Bot 基类](src/core/bot/index.ts)、[发送包装](src/core/bot/instance/bot.ts)、[Session](src/core/pipeline/session.ts)、[宿主分发](packages/app/runtime/transport.ts)、[通知归一化](src/core/pipeline/notice.ts)。
- 下文的“已接”指走到具体适配器代码或宿主分发；上游支持、账号权限和网关配置仍是实际使用条件。基类方法有类型声明、适配器有同名方法但只抛错、服务端返回空对象，均不算完成对应功能。

## 各适配器的关键差异

| 操作或事件 | OneBot v11 | Satori | Telegram | QQ 官方 |
| --- | --- | --- | --- | --- |
| 主动编辑消息 | `updateMessage` 明确抛错 | `updateMessage → message.update` | `updateMessage → editMessageText`，覆盖文本 | 基类不支持 |
| 主动撤回消息 | `delete_msg` | `message.delete` | Bot API 的 `deleteMessage` | 基类不支持 |
| 收到修改、撤回通知 | 群撤回、好友撤回 → `message-deleted`；无标准编辑通知映射 | 收到上游同名事件时可转发 | `edited_message → message-updated`；当前轮询未接撤回 | 当前网关映射未接这两项 |
| 机器人或成员进退群 | 区分机器人本人、其他成员；另有群名片更新 | 透传上游标准资源事件 | 从服务消息区分本人和其他成员进退 | 可映射频道成员增改删；取决于网关投递和 intents，默认订阅群与 C2C 消息，不能据此认定所有普通 QQ 群均有通知 |
| 好友申请、加群申请、邀请 | 三类通知均有；QQ 工具箱可审批 | 上游提供的标准通知可转发；无通用审批方法 | 当前轮询的更新类型只含 message、edited_message | 未找到对应映射 |
| 戳一戳 | 收到群聊或私聊戳，通过 chat-notice；发送支持 poke 元素，按网关能力回退 action | 特定 internal 包可转为 poke；出站能力列表未声明 poke | 未声明 | 未声明 |
| 登录变化 | 本机连接与 Bot 状态 | 消费上游登录事件并更新绑定/在线状态 | 有本地 Bot 生命周期 | 有本地 Bot 和网关就绪/断开状态 |

沙盒经 Satori 接入。沙盒服务端实现消息修改、删除、历史查询，并推送对应修改/删除事件；模拟成员加入也有事件。沙盒的 reaction.create/delete 分支只返回空对象，不能用它证明表态已持久化或已广播。[沙盒服务端](packages/modules/sandbox/server.ts)

适配器证据见 [OneBot 方法](packages/adapters/qq/onebot-v11/src/bot.ts)、[OneBot 通知](packages/adapters/qq/onebot-v11/src/notices.ts)、[OneBot 通知出口](packages/adapters/qq/onebot-v11/src/plugin.ts)、[戳的发出路径](packages/adapters/qq/onebot-v11/src/message/poke.ts)、[Satori](packages/adapters/satori/src/index.ts)、[Telegram 方法](packages/adapters/telegram/src/bot.ts)、[Telegram 轮询](packages/adapters/telegram/src/plugin.ts)、[QQ 官方方法](packages/adapters/qq/qq-official/src/bot.ts)、[QQ 官方网关事件](packages/adapters/qq/qq-official/src/index.ts)。

## Bot 方法与实例成员

下表覆盖上述 42 个资源方法，按接入方式合并同类项。

| Koishi 方法 | AuraBot 现状 |
| --- | --- |
| sendMessage、sendPrivateMessage | 四个适配器都有发送入口。BotLike 返回平台回执，公开类型为 Promise<unknown>；Koishi 返回消息 ID 数组。私聊第三参数在两边分别用于 AuraBot 发送选项和 Koishi 可选 guildId。 |
| getMessage、deleteMessage | 单条查询已接 OneBot/Satori；撤回支持见上表。宿主包装层支持多个 ID，逐条调用，非原子批量。 |
| editMessage | 公共 SDK 缺同名方法。已有 updateMessage 承诺返回 Message，Koishi 的 editMessage 返回 Promise<void>。Satori 调用后会映射响应，不宜假定任意网关都回传完整消息。 |
| getMessageList、getMessageIter | 前者已实现另一套签名，返回数组；getMessagePage(channelId, query) 才保留分页游标，OneBot/Satori 有具体实现。缺标准异步迭代器。 |
| broadcast | 有 ctx.broadcast；Bot 实例缺该入口，发送范围、返回值和延时参数需要对应。 |
| getUser、getGuild、getChannel | OneBot、Satori、Telegram 有实现；Telegram 的用户查询限于可访问私聊，OneBot 按平台房间模型映射频道。 |
| getFriendList、getGuildList、getChannelList | OneBot/Satori 有接口，公开返回数组；Satori 当前只取返回页的行。SDK 未按 Koishi 暴露 next 入参及分页结果。OneBot 的频道列表是群到频道的映射。 |
| getFriendIter、getGuildIter、getChannelIter | 缺公开异步迭代器。 |
| getGuildMember、getGuildMemberList、getGuildMemberIter | 列成员已有 getUserList(guildId)，OneBot/Satori 实现，返回数组。标准三项均缺对应的公共签名。 |
| handleFriendRequest、handleGuildRequest、handleGuildMemberRequest | 缺通用 Bot 方法。QQ 工具箱已有原生审批调用，区分入群申请和邀请的 sub_type，可作为 OneBot 实现依据。 |
| kickGuildMember、muteGuildMember | 缺通用 Bot 方法。官方 QQ 工具箱通过原生 action 实现踢人和禁言，迁移需保留调用者权限及时间单位转换。 |
| createChannel、updateChannel、deleteChannel、createDirectChannel | 缺公共方法。Satori 私聊发送内部已调用 user.channel.create 并缓存频道 ID，可复用其账号切换保护。 |
| getGuildRoleList、getGuildRoleIter、createGuildRole、updateGuildRole、deleteGuildRole、setGuildMemberRole、unsetGuildMemberRole | 均缺通用方法。OneBot 的设置群管理员与任意角色 CRUD 语义不同。 |
| createReaction、deleteReaction | Satori 有协议调用；Telegram 操作自己的表态，删除会清空自己的表态集合。OneBot 只实现添加，依赖网关扩展；接口未覆盖 Koishi 删除指定用户表态的可选 userId。 |
| clearReaction、getReactionList、getReactionIter | 均缺通用方法。 |
| getLogin | 缺统一 Login 资源返回值。getSelf() 和 status 可作为本机数据来源之一；getSelf() 的基类默认只返回 ID。 |

实例属性中，platform、selfId 已有，status 使用 AuraBot 字符串状态，internal 是可调用的方法。Koishi 的 internal 是协议对象。adapter、config、ctx、user 没有等价的公共 Bot 属性。实例级 start、stop、dispatch(session)、session(event?)、online、offline 没有统一的同名同义契约。现有连接注册、适配器私有 dispatch/markOnline/markOffline、Session 工厂分别承担部分职责。连接操作可继续归宿主管理，除非有具体兼容需求。

## Session 属性与方法

| Koishi 成员 | 当前插件能做到什么 |
| --- | --- |
| bot、platform、channelId、guildId、userId、messageId、timestamp、isDirect、elements、content | 主要字段可读。content 可由元素树生成纯文本；需要结构化消息时读取 elements。 |
| quote | 有 MessageQuote，含 ID、频道及可选原文、作者、时间和撤回时间；不是完整的 Koishi Message 资源。 |
| id、type | 同名但含义不同。AuraBot 的 id 是 messageId 的别名，type 是 private/group/channel 等目标种类；Koishi 分别表示事件 ID 和事件类型。旧插件依赖当前行为，迁移宜先增加 event.id、event.type。 |
| app、event、author、channelName、guildName、selfId | 缺完整公共入口。selfId 可从 session.bot.selfId 取；userName 只是名字，无法替代合并了成员信息的 author。运行时 raw 也没有标准事件信封的字段保证。 |
| user、channel、observeUser、observeChannel | 缺 Koishi 可观察数据库记录和指定字段加载契约。已有身份库与 session.authority；实现写回时需保留既有授权校验，不能把 authority 当作普通可写字段。 |
| send、execute | send 按当前目标发送，返回可撤回的 ID 数组。execute(text) 重新进入管线；缺 Koishi 的 Argv、next 参数及结果语义。 |
| prompt | 基础等待用户回复已实现，可返回文本或元素，也有 promptMessage。超时可得到 null；缺 Koishi 的 callback 返回值重载。 |
| sendQueued、cancelQueued、suggest | 没有公开 Session 方法。聊天模块内的发送队列不等于可由插件逐会话取消的队列。 |

## 事件从网关到插件的差距

- **登录**。注册表已有 online/offline 转换，管理页面也会刷新账号资料。Satori 处理 login-added/updated/removed 时先更新绑定和状态；removed 和离线更新会在后续分支提前返回。部分在线事件可能继续到 adapter/* 原始通道。宿主的 platformNotice 清单没有这三种事件，普通适配器事件路径还要满足实例启用和主人绑定条件。因此尚不能依赖 ctx.on('login-added' 等) 在刚创建机器人、掉线或卸载时收到带 login 的统一通知。区分短暂掉线和删除登录至关重要。[注册与释放](src/core/bot/adapter/contract.ts) · [状态及资料刷新](src/core/bot/adapter/registry.ts)
- **消息**。入站消息走 emitMessage，宿主触发 message(session) 并进入管线。Koishi 的 message-created 在文档里有 message 别名；当前缺同名主事件的统一订阅。message-updated、message-deleted 已列入公共资源通知，通知对象含 bot、event 字符串、data 等，形状与普通 Session 不同。
- **群与好友**。资源通道已识别 guild-added/updated/removed/request、guild-member-added/updated/removed/request、friend-request。OneBot 的 friend_add 表示好友已添加，另走 chat-notice/action=friend；群名修改走 action=group-name。应用方需区分好友申请与添加成功、机器人入群与其他成员入群。好友添加成功及 poke 均按平台扩展审视。
- **角色、表态与交互**。guild-role-created/updated/deleted、reaction-added/removed 在归一化清单里，Satori 可在上游提供时转发。清单存在不能证明每个适配器都会产生事件。interaction/button 和 interaction/command 缺通用资源通知，特定 Satori 原始事件有机会经 adapter/* 透传。
- **戳一戳**。OneBot 的 chat-notice/action=poke 由聊天入口处理，同时可发 adapter/chat-notice。Satori 的部分 internal 事件转成独立 poke；两者对插件的订阅名和负载不同。聊天配置默认关闭“戳触发 AI 回复”，应分别验证收到通知、写入历史、触发回复、主动发戳四个行为。[聊天接入](packages/app/runtime/chat-gateway.ts)

## 建议实施顺序与验收条件

1. **先定义可选能力与兼容边界。** 新增独立的 Bot 方法能力及入站事件能力查询；保留 supports('poke' 等) 对消息元素的原有用途。SDK 用可选方法或类型守卫表示各适配器真正支持的 API。保留旧签名、旧事件入口及其单次投递语义。用例覆盖未实现、继承占位、网关拒绝和正常返回。
2. **建立 Login 与通用事件信封。** 由注册表统一发出创建、变更、移除事件，接入 Satori 上游登录快照并去重，确保三类事件带 login、平台和 AuraBot 实例标识。网关掉线是状态更新，移除实例才触发本机移除；明确上游单账号被移除时的绑定语义。用两个实例模拟首次创建、未绑主人、资料更新、重连、换号、卸载及迟到事件。生命周期通知单独分发，聊天白名单继续约束对话入口。
3. **优先补编辑、审批和戳的完整路径。** 给支持编辑的适配器增加 editMessage，兼容 updateMessage。OneBot 的撤回沿用 delete_msg。把三个申请审批方法接到正确的原生请求，插件保留权限、撤销和重复处理检查；明确申请 flag 的实例归属。统一 poke 规范事件，同时保留旧订阅。验收必须检查同一包只触发一次业务处理，修改、撤回、申请成功均有可观察结果，关闭 AI 回复后仍能观察已放行的通知。
4. **补资源查询与 Session 易用接口。** 先增加真实分页、成员查询和 Iter 系列，再补 session.selfId、author、sendQueued/cancelQueued 等。分页用两页数据及重复游标验证；队列以实例和会话隔离。对 Session.id/type、列表返回值、Bot 发送回执等有破坏性的变更，提供并行新入口或大版本切换。角色、频道管理、表态列表、交互及数据库观察接口按实际平台逐个接入，仅声明已兑现的能力。
5. **建立适配器契约测试。** 对每个声称支持的操作分别测出站请求、上游失败和入站通知，覆盖 SDK → 包装层 → 适配器 → 网关，以及网关 → 宿主 → 插件监听。用模拟网关与沙盒跑回归，真实平台交付单独记录。沙盒表态若仅返回空成功，先实现状态或明确报告不支持。

## 本轮验证

在当前本地工作树运行 8 个现有测试文件，共 45 项，29 项通过、16 项失败。覆盖 bot-api、bot-session、message-page、satori-client、satori-adapter-e2e、qq-official-bot-adapter、onebot-login-buffer 和 chat-time-poke。OneBot 的 getSelf 断言期望对象缺少实现已返回的 avatar；其余失败位于聊天时间/戳后续对话测试（含子测试），出现等待消息或轮次超时。这不能据以认定 OneBot 没收到戳，也不足以确认 AI 对话链已通过。

另以本地构造的 OneBot 事件调用实际转换函数，确认好友申请、成员入群申请、机器人入群邀请、本人/其他成员入群及撤回分别映射到预期事件；确认戳和好友添加完成走聊天通知，三个 login 事件未被 platformNotice 归一化。此次没有向真实 QQ、Telegram 账号发消息，也没有部署或改动业务代码。
