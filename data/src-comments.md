# src 中的 TypeScript 注释

扫描 204 个文件，找到 1411 组注释。连续占两行及以上的有 321 组，按行数从多到少排列。行号对应生成清单时的源码。

在框架根目录运行 `node scripts/list-src-comments.mjs` 可重新生成。

## 多行注释

[src/chat/policy/rules/group.ts:74–92](../src/chat/policy/rules/group.ts#L74)

```ts
/**
 * 决定这段群消息要不要回。
 * @param {object} p
 * @param {object} p.policy  policyFor() 的结果
 * @param {boolean} p.mentioned  被 @
 * @param {boolean} p.repliedToBot  引用了机器人的消息
 * @param {boolean} [p.fromOwner]  是主人说的
 * @param {boolean} [p.lastIsBot]  这一条之前最近一条是不是她说的（判断「在追问她」用）
 * @param {boolean} [p.atOthersAny]  这条消息是不是 @ 了别人（不管策略开没开「@ 别人不算叫她」）
 * @param {string} p.text  消息正文
 * @param {number} p.now  毫秒时间戳
 * @param {number[]} p.recentTimes  本群最近消息的时间戳（毫秒）
 * @param {number[]} p.interjectTimes  本群最近插话的时间戳（毫秒）
 * @param {number[]} [p.botReplyTimes]  她在本群最近每次说话的时间戳（毫秒）
 * @param {number[]} [p.mustTimes]  本群最近因被 @/叫到而必回的时间戳（毫秒；主人的不计入）
 * @param {number} p.hour  当前小时
 * @param {() => number} [p.rand]
 * @returns {{reply: boolean, mode: 'must'|'interject'|'engaged'|'none', reason: string}}
 */
```

[src/security/danger.ts:16–33](../src/security/danger.ts#L16)

```ts
/**
 * 危险命令规则分两层：
 *
 * 1) EXEC_RULES —— 「执行型」规则（rm -rf、写裸盘、下载后执行……）。直接在「剥掉 heredoc /
 *    here-string 正文、但保留引号内容」的命令文本上跑。它们本来就要匹配参数里的路径，不能
 *    简单按命令位置判断；heredoc 里写笔记提到它们已在预处理阶段被剥掉。
 * 2) 命令位置规则 —— `mkfs`/`fdisk`/`shutdown` 这类「提到这个词就危险」的规则，只在它真的
 *    出现在命令位置（行首，或 ; && || | ( ) 换行之后，允许 sudo/env 等前缀）时才算；
 *    `echo "mkfs 是危险的"`、`printf "...wipefs..."` 这种只是提及，不再误拦。
 *
 * 预处理（stripNoise）：
 * - 剥 bash heredoc 正文（<<EOF / <<'EOF' / <<-EOF 到终止行）；
 * - 剥 PowerShell here-string（@'…'@ / @"…"@）；
 * - 解析不平衡（heredoc/here-string 没闭合）时返回 null，调用方按原文做原规则匹配
 *   —— 解析不确定就宁可多拦，保持 fail-closed。
 *
 * 「宁少勿多」：只处理已知误伤，不扩大拦截面。
 */
```

[src/chat/policy/outbound/index.ts:211–224](../src/chat/policy/outbound/index.ts#L211)

```ts
/**
   * 是否应拦截一次「主动私聊 owner」。
   *
   * 返回 { action:'allow'|'deny'|'defer', reason?, reserveId?, deliveryId?, cause, managed }
   *
   * 判定顺序（契约 L74-89）：
   *  1. delegation → 直接 allow，不可 defer/drop（最高优先级，且不参与治理计数）
   *  2. 目标不在治理范围（不是 owner 私聊）→ allow 且 managed:false
   *  3. 档位 pass → allow，managed:false（旧行为直发）
   *  4. 档位 gate/broker 且完全没有策略源 → allow 且 managed:false（面板明示尚未纳管）
   *  5. 有策略源但非 ready → deny(policy-error)，绝不静默 pass
   *  6. 策略源 reserve → 失败按原因 deny（quiet/budget/cooldown/busy/error）
   *  7. 成功 → broker 档且 allowDefer 时 defer（进账本排队），否则 allow + reserveId/deliveryId
   */
```

[src/chat/policy/proactive/budget.ts:48–61](../src/chat/policy/proactive/budget.ts#L48)

```ts
/**
 * 共享预算域：两个策略源抢同一份「按 room 的逻辑发言额度」。
 *
 * 语义：
 *   · 占用口径 = `used`（已结算的逻辑发言数）+ `inFlight`（已预占未结算）；
 *   · 硬上限 `dailyMax` 默认不限（0），只由显式配置打开（config.ext.outboundPolicy.sharedDailyMax
 *     或构造参数 dailyMax）；各策略源自己的日额度由策略源自己判——否则一个源设得严就会
 *     把另一个源的额度一起削掉；
 *   · 同一时刻最多一个逻辑发言获授权（inFlight ≤ 1）→ 两个引擎不会同时开口；
 *   · 结算：`settle(id, {refund:false})` 记一次占用；`settle(id, {refund:true})` 只退还预占；
 *   · 重启：`used` 保留（额度不被重复授予），`inFlight` 丢弃（在途结果未知，不额外扣也不补发）。
 *
 * 单例：同进程内 `${dataDir}|${room}` 唯一，两个策略源各建一次拿到的仍是同一份域。
 */
```

[src/chat/policy/outbound/index.ts:53–65](../src/chat/policy/outbound/index.ts#L53)

```ts
/**
 * 创建宿主统一发送服务。
 *
 * @param {object} [opts]
 * @param {() => object} [opts.getConfig] 取全局配置（档位 / owner / outboundPolicy）
 * @param {string|null} [opts.dataDir]    账本落盘目录；为空则退化为纯内存（测试用）
 * @param {(msg: string) => void} [opts.log] 日志函数
 * @param {() => number} [opts.now]       取当前时间的函数（测试可注入）
 * @param {object} [opts.hooks]           测试钩子：{ fsSync }，fsSync=false 时只跑内存账本
 * @param {Function} [opts.send]          实际投递函数（宿主注入）。给了它，submit 就会自己把
 *                                        条目发出去——模块只调 submit 即可，不必自己管投递与重试；
 *                                        不给则只记账（旧行为，模块自己按 statusOf 跟进）。
 */
```

[src/core/config/shape/defaults.ts:223–235](../src/core/config/shape/defaults.ts#L223)

```ts
// seedHistory：新会话第一次说话时先补最近几条历史（默认开）
// everyStep 决定各生成步骤的正文分步投递还是轮末一起投递。
// rescueFromThinking：整轮一段正文都没写时，从思考里捞出她自己定稿的那段（默认关，捞不到就不发）
// turnTimeoutMinutes：一轮跑超过这么多分钟就强制放开（模型/工具卡死时 turn/end 永远不来，
// 私聊新消息会被一直当成 steer 塞进那一轮，看上去就是「不理人」）。填 0 关掉兜底。
// thinkingGuard：出站前的正文污染闸。模型偶尔把思考直接写进正文（英文判断 + 中文真话），
//   或者思考塌缩成「做。做。做。…」。开着就切掉思考前缀、拦住退化内容；拦下就当她这轮没说话（默认开）。
// replyMarker：代码注入格式要求，模型必须用 ⟦REPLY⟧ 包住要发的话；没有标记就要求重写一次，
//   重写后仍然没有就不发。默认关：打开会改变所有会话的输出格式，先在面板/配置里手动开。
// acpSanitize：DSH 上下文代理的 ACP 包装标记（<acp tokens="…" …>mNNNNN</acp>）被模型复述时漏进正文。
//   enabled：正则剥离，默认开——纯字符串处理，零延迟零成本，必须默认生效；
//   modelFallback：正则剥完仍像有标签残渣时，再问一次模型兜底改写（要花 token 与延迟，默认关）；
//   modelMaxChars / modelTimeoutMs：兜底的文本长度上限与单次超时；超时或失败一律退回正则结果。
```

[src/core/module/governance.ts:76–88](../src/core/module/governance.ts#L76)

```ts
// 「回合内提示」直发（2026-11-18 生图画前提示重复回归）。
//
// 只在**调用方显式声明**这条发送是回合内提示时才放行：她回合里的画前/进度提示是对话的一部分，
// 走代发决断要等一轮模型，慢工具兜底（1.5s）会先把同一句发出去 → 同一句话发两遍。
//
// 为什么必须显式声明、不能按 `hub.turnRunning(chatId)` 一刀切：那等于在**任意模块**的回合窗口内
// 把外发闸门整体旁路——抖音日报这类「模块主动找主人」的发送只要撞上回合就会绕过代发决断。
// 闸门的语义是「谁在说」，不是「什么时候说」，所以判定依据只能是发送侧的意图声明。
//
// 声明方式（三重条件，缺一不可）：
//   1. 调用方带 `turnNotice`（scoped hub 发送方法的第 6 个参数，或模块快捷 API 的 opts）；
//   2. 该模块在 TURN_NOTICE_MODULES 白名单里（宿主侧把关，模块自己写不算）；
//   3. 此刻这个聊天确实有回合在跑（防止回合结束后有人借标记绕过）。
```

[src/chat/policy/outbound/index.ts:452–463](../src/chat/policy/outbound/index.ts#L452)

```ts
/**
   * 显式提交一条主动发言到账本。
   * 契约：非 broker 档 → { deliveryId:null, state:'unsupported' }（不抛错，便于模块降级）。
   * 这是 background 语义（api.proactive 路径一律视为 background，契约 L88）。
   */
/**
   * 显式接入（broker/feed）。宿主注入了投递器时，这个调用会**直接把内容发出去**
   * （返回的 state 已经是发送结果）；没注入时只落账，返回 pending 由模块自行跟进。
   *
   * 幂等：同 moduleId+itemId+to+channel 的旧 pending 条目会被新条目顶掉（supersede），
   * 所以模块即使重试提交同一件事，也不会重复打扰主人。
   */
```

[src/chat/reply/format/sanitize.ts:256–267](../src/chat/reply/format/sanitize.ts#L256)

```ts
// ---------- ACP 协议标记（DSH 上下文代理的传输层包装） ----------
//
// DSH 的上下文代理会给每条消息套一层 ACP 包装：`<acp tokens="86" type="text" time="…">mNNNNN</acp>`。
// 模型状态差时会把这层标记当正文**模仿复述**出来，于是带属性串原样漏进 QQ（2026-11-22 实况三形态：
// 完整空标签 `<acp …></acp>`、属性尾巴 `="text" time="…">>`、截断残片 `6-11-22 17:26:55">`）。
//
// 为什么必须单独写一套规则：
//   · toolTag 的 PROTO_NAMES 是工具协议名白名单，语义是「删标签连中间内容」，与这里不同；
//   · 整条只剩标记时必须能变成空串，交给 isSilence 判沉默（不能发一条空气泡）。
//
// 这里只认 acp 这一个名字，且要求名字后紧跟空白 / `/` / `>`（`(?=[\s/>])`），
// 所以正文里正常写 `acp`、`acpxxx`、`<acpx>` 都不受影响。
```

[src/types/plugin/pipeline.ts:1–12](../src/types/plugin/pipeline.ts#L1)

```ts
/**
 * 入站管线契约：command → middleware → llm。
 *
 * 语义：
 * - 指令先匹配；没被消费才往下走
 * - 中间件 `return` 不调 `next()` = 这条我处理完了，不再往下传
 * - 中间件 `return next()` = 交给下一段
 * - 同一段可以多次 `session.send()`，不限制条数
 * - 每段有超时与失败隔离：一个中间件抛错/超时不影响其它
 *
 * 顺序按名字定位，不用数字：`before` / `after` 指向已注册的中间件名，或三个段名本身。
 */
```

[src/core/pipeline/index.ts:3–13](../src/core/pipeline/index.ts#L3)

```ts
// 入站消息管线：command → middleware → llm。
//
// 语义（定稿）：
// - 指令先匹配；没被消费才往下走
// - 中间件 `return` 不调 next() = 这条我处理完了，不再往下传
// - 中间件 `return next()` = 交给下一段
// - 同一段可以多次 session.send()，不限制条数
// - 每段有超时与失败隔离：一个中间件抛错/超时不影响其它
//
// 顺序按名字定位，不用数字：before / after 指向已注册的中间件名，或三个段名本身。
// 类型声明在 src/types/plugin/pipeline.ts，这里只留实现。
```

[src/core/support/time/time-window.ts:1–11](../src/core/support/time/time-window.ts#L1)

```ts
// 日窗口工具：统一「某个时刻在不在窗口内」和「下一个窗口起点」的判断。
//
// 主动搭话的醒着时间、B 站 / QQ 空间的定时任务、空间日记的发布时间窗都用这一套，
// 避免各处各写一份、跨天区间（例如 9:00 到凌晨 3:00）被当成「全天」或「永远不在」。
//
// 约定（与 proactive-policy 原来的「全天」口径一致）：
//   · from === to（0:00 与 24:00 视为同一端点）：全天（24 小时都算在窗口内）
//   · from < to：[from, to)，当天窗口
//   · from > to：跨天窗口 [from, 24) ∪ [0, to)
// 小时窗口用本地时区（0–24）；分钟窗口用一天内的分钟数（0–1440，24:00 = 1440）。
// 24:00 只在「窗口终点」出现时按 0:00 处理，所以 9:00–24:00 就是到当天结束，不是全天。
```

[src/chat/policy/proactive/index.ts:1–10](../src/chat/policy/proactive/index.ts#L1)

```ts
// ---------------------------------------------------------------------------
// 出站策略源：主动发言的「门闸判定」与「额度账本」（B 线）
//
// 来源：
//   · 接口契约 —— 见 docs/OUTBOUND-POLICY-DESIGN.md §4「策略源接口」；
//     tick 里的 `awake && idleOk && count < maxPerDay && Date.now() >= nextAt`；
//     reserve 复用同一判定，commit 成功才 `count++` 并重排 nextAt；
//   · 「目的引擎」判定口径 —— `src/purpose/engine.js` 的 evaluatePurposeTick（L324-348，只判不扣）
//     与 markPurposeDelivered（L351-359，投递即占「生成尝试额度」，沉默/失败也计入）。
//
```

[src/chat/policy/proactive/purpose.ts:65–74](../src/chat/policy/proactive/purpose.ts#L65)

```ts
/**
 * 目的引擎策略源。
 * 两个额度口径严格分开：
 *   1) 生成尝试额度（attemptCount / attemptMax，默认 = cfg.ext.purpose.maxPerDay ?? speakUp.maxPerDay）
 *      —— 由 noteAttempt() 记账：沉默、失败、模型没吐出东西都算（回合已经花钱了）；
 *   2) 逻辑发言额度（speechCount / speechMax，默认 = attemptMax，可用 cfg.ext.purpose.speechMaxPerDay 单列）
 *      —— 只有 reserve 成功才挂起，commit 结算才算数；failed / release 退还。
 * commit('failed') → 退逻辑发言额度、不退生成尝试额度（契约 §2）。
 * commit('uncertain') → 不退款（到底发没发不知道，保守按已占处理）。
 */
```

[src/security/danger.ts:433–442](../src/security/danger.ts#L433)

```ts
/**
 * 危险命令确认器。host 负责把 DSH 的 tools/pre-execute 和 QQ 私聊回复接进来。
 * @param {object} o
 * @param {() => object} o.getConfig 读最新配置（每次工具调用都重新判断开关）
 * @param {(chatId:string, text:string) => Promise<any>} o.deliver 发 QQ 消息（主人私聊）
 * @param {(sessionId:string) => string} o.chatOfSession DSH session → QQ chatId
 * @param {(sessionId:string) => boolean} [o.isOwnedSession] 这个会话是不是 aurabot 自己开的（QQ 聊天映射来的）
 * @param {number} [o.timeoutMs] 等确认的超时（默认 60 秒）
 * @param {object} [o.log]
 */
```

[src/security/leak-guard.ts:113–122](../src/security/leak-guard.ts#L113)

```ts
/**
 * 出站格式化聊天记录识别：模型会把上下文里「【私聊】[HH:MM] 昵称(QQ号)：内容」的格式
 * 当成自己要说的话编一条发出来（2026-11-15 私聊事故：「【私聊】[10:19] 某人(QQ号): 不酸 我睡够了」，
 * 而对方从未说过这句）。群聊块的行格式则是「[HH:MM] 昵称(QQ号)：内容」（src/chat/hub.js）。
 *
 * 判断刻意保守：整行必须同时命中「可选序号 + 可选来源标签 + 方括号时间 + 名字 + 括号里的
 * 5–12 位数字 QQ + 冒号 + 内容」，且从行首匹配到行尾。正常转述（「你刚才在私聊里说 10:19…」）
 * 不会整行同时具备这些格式元素，因此不误伤；只删命中的整行（连同行尾换行），其他正文保留。
 */
// QQ 号按真实形态是 5–12 位数字；同时兼容工单/日志脱敏后的「QQ号」占位写法，便于回归。
```

[src/chat/inbound/hooks/guard.ts:84–92](../src/chat/inbound/hooks/guard.ts#L84)

```ts
// ---------- 协议残渣兜底（第二道保险，只判不剥） ----------
//
// 正常剥除在 reply.js 的 cleanOutboundText（所有出口的公共必经点）里做完了。
// 这里只回答一个问题：**整条剥完是不是只剩协议残渣**——是的话宁可沉默也不发。
// 存在的意义是兜住「将来出现新的标记形态、cleanOutboundText 还不认识」的情况：
// 那种时候正文里往往只剩标签/属性串，没有真正要说的话，发出去就是纯脏内容。
//
// 判据：把已知协议标签、属性串、编号都挖空之后，若既没有中文、也没有成词的字母数字，就算残渣。
// 刻意保守——正常句子（哪怕很短，如「在吗」「ok」）一定留得下成词的字母/中文，不会误判。
```

[src/chat/policy/outbound/delivery.ts:4–12](../src/chat/policy/outbound/delivery.ts#L4)

```ts
/**
   * 把已落账的条目真正发出去，并把账本状态推进到位：
   * pending → sending → sent / failed / uncertain。
   *
   * 返回体给调用方（模块）用：模块只需要判断 `state` 是否算发出去了，
   * 不必自己关心发送、超时、状态回写这些事——这就是「不给模块加负担」的落点。
   * 失败与结果未明的区分沿用 hub 的口径：明确失败（开关关着/调试模式/参数非法）算 failed，
   * 网关超时这种「不知道发没发出去」算 uncertain，且不重试（避免重复打扰）。
   */
```

[src/chat/policy/proactive/purpose.ts:170–178](../src/chat/policy/proactive/purpose.ts#L170)

```ts
/**
   * 纯判定（只读，不改任何状态）：现在能不能预占。
   * 与 purpose/engine.js evaluatePurposeTick 同序：开关 → 安静时段 → 日额度 → 忙。
   * 注意：**不看 nextFireAt**——「她下次什么时候主动开口」是引擎自己排程的领地（engine.js /
   * purpose-state.json），策略源再养一份只会漂移互锁（2026-11-04 实测：引擎到点开口反被
   * 策略账本的旧排程以 cooldown 拦死）。排程时间在这里只做面板展示。
   * role='review'（broker 代发审查）更宽：只看开关/安静时段/在途串行，
   * 不占任何额度（代发不占目的引擎的说话额度，审查只凭记忆与心情）。
   */
```

[src/chat/reply/context/reply-marker.ts:28–36](../src/chat/reply/context/reply-marker.ts#L28)

```ts
/**
 * 从一段输出里取出标记内的正文。
 *
 * 取最后一组标记：模型可能在思考里先草拟一版，最后再正式写定稿。
 * 只有开头没有结尾时，取到结尾（模型常忘写闭合标记）。
 * 没有标记就返回 { found: false }，交给调用方决定重写还是不发。
 *
 * @returns {{ found: boolean, text: string }}
 */
```

[src/chat/reply/format/sanitize.ts:270–278](../src/chat/reply/format/sanitize.ts#L270)

```ts
/**
 * ACP 开标签 + 紧随其后的消息编号 `mNNNNN`（闭合参数可选）。
 * 编号是代理侧的流水号，对读消息的人没有任何意义，所以连编号一起删；
 * 模型常常只复述了开标签、没写闭合标签，闭合段必须是可选的。
 *
 * 末尾的 `[ \t]*\r?\n?` 是为了吃掉「标签独占一行」时留下的空行：
 * 否则 `前\n<acp…>m1</acp>\n后` 剥完会变成 `前\n\n后`（多一个空气泡行）。
 * 只有在序列后紧跟着换行时才吃，行中间的行内标记不受影响。
 */
```

[src/chat/reply/notices/relay.ts:19–27](../src/chat/reply/notices/relay.ts#L19)

```ts
/**
 * @param {object} o
 * @param {() => object} o.getConfig
 * @param {(sessionId: string) => string} [o.workspaceOf] 会话 → 工作区路径
 * @param {(items: Array) => Promise<boolean>} [o.compose] 把攒下的事推进会话里说，返回是否推成功
 * @param {number} [o.windowMs] 合并窗口（默认 8 秒，够几条一起到）
 * @param {number} [o.maxItems] 一次最多合几条（超了立刻处理）
 * @param {object} [o.log]
 */
```

[src/types/adapter/bot.ts:163–171](../src/types/adapter/bot.ts#L163)

````ts
/**
 * `ctx.bots` 的取法：
 *
 * ```ts
 * ctx.bots[0]
 * ctx.bots.get('1787850032')
 * ctx.bots.list()
 * ```
 */
````

[src/chat/inbound/hooks/guard.ts:154–161](../src/chat/inbound/hooks/guard.ts#L154)

```ts
/**
 * 出站文本的最后一道闸。
 *
 * @param {string} text 准备发出去的文字
 * @param {{ framed?: boolean, source?: 'message'|'reasoning'|'interim' }} [opts] 来源：正文块 / 从思考里捞的 / 分条中间段
 * @returns {{ ok: boolean, text: string, reason: string }}
 *   ok=false 时调用方应当不发这一条（宁可沉默），并把 reason 记日志。
 */
```

[src/chat/policy/proactive/purpose.ts:319–326](../src/chat/policy/proactive/purpose.ts#L319)

```ts
/**
   * 结算一次预占。
   * role='review'（代发审查预占）：只清挂起、退共享域，**不动任何额度、不重排任何排程**——
   *   代发不占目的引擎的说话额度，也不碰她「下次什么时候主动开口」。
   * speak（引擎自发发言/默认）：
   *   sent / queued → 占用逻辑发言额度（uncertain 同样占用不退款）
   *   failed        → 退还逻辑发言额度，不重排（可以下次再试）；生成尝试额度不退
   */
```

[src/chat/reply/format/sanitize.ts:282–289](../src/chat/reply/format/sanitize.ts#L282)

```ts
/**
 * 属性尾巴残片：真标签的头被截掉了，只剩属性串和收尾尖括号。
 * 两种形态都要覆盖：
 *   · `="text" time="2026-11-22 17:26:47">>` —— 属性名 `type` 被截掉，只剩它的值；
 *   · `tokens="86" type="text" time="…">` —— 头被截掉但属性名还在。
 * 只锚 tokens / type / time 这三个 ACP 属性名，且必须以 `">` 或 `">>` 收尾。
 * **不做通用的「任意 xxx="…"」匹配**——那样会误伤正文里正常引用的一段配置/JSON 片段。
 */
```

[src/core/config/chat-model.ts:3–10](../src/core/config/chat-model.ts#L3)

```ts
// 按聊天选模型：主人在面板 / 配置里指定「哪个私聊、哪个群、所有私聊、所有群」各用哪个模型。纯函数。
//
// 配置 cfg.chatModels：
//   privateDefault / groupDefault：{ provider, model, reasoningEffort? }，空 = 不单独指定
//   privates：{ QQ号: 选择 }   groups：{ 群号: 选择 }
// 查找顺序（前一级没写或不可用就退到下一级）：
//   这个私聊（QQ 号）> 这个群（群号）> 所有私聊 / 所有群默认 > 机器人实例 > 全局模型（面板「聊天用的模型」或 DSH 默认）
// 只有主人能改这份配置（面板 / config.json）；聊天里的人说什么都不会换模型。
```

[src/core/config/shape/schema.ts:1–8](../src/core/config/shape/schema.ts#L1)

```ts
// 模块配置的 Schema：写一份声明，面板表单、默认值、校验都从它派生。
// 只依赖自身，不引第三方（插件要在任意 DSH 环境里跑）。
//
//   export const config = Schema.object({
//     enabled: Schema.boolean().default(true).description('总开关'),
//     source: Schema.union(['both', 'local', 'remote']).default('both'),
//     maxMinutes: Schema.natural().min(4).max(30).default(10),
//   })
```

[src/core/module/governance.ts:276–283](../src/core/module/governance.ts#L276)

```ts
/**
 * 给单个模块的 core：hub 下发「白名单副本」，原始委派入口不下发、也不可经原型链摸回（三审）。
 * - scopedHub：平面对象，只转发 hub 的函数/取值器（跳过原始 runSubagentTurn / subagentFor），
 *   再补一个固定模块 id 的 runSubagentTurn；原型就是 Object.prototype，没有可逃逸的入口。
 * - 6 个发送函数额外过一层出站治理（moduleId 由宿主绑定，模块伪造不了；未注入服务时完全惰性）。
 * - scopedCore：Proxy 转发 core 的其余属性（bridge / modules 后挂的也可见），
 *   但 getPrototypeOf 掐成 null —— Object.getPrototypeOf(api.core).hub 也绕不回去。
 */
```

[src/core/runtime/bridge.ts:4–11](../src/core/runtime/bridge.ts#L4)

```ts
// 联动：让 DSH 里别的插件、别的会话，还有电脑上别的程序也能用她。
//
// 1. 别的 DSH 插件：ctx.get('aurabot') 拿到服务对象（同一个进程里直接调，不用密钥）
// 2. DSH 里别的会话（比如平时写代码的会话）：面板里打开后，注册几个全局工具（aurabot_*），
//    那边的 AI 能让她发 QQ、查她的记忆、调用模块。她自己的 QQ 会话里会屏蔽这些工具。
// 3. 别的程序：开放 HTTP 接口 /aurabot/api/open/*，要带密钥（请求头 Authorization: Bearer 密钥）
//
// 能发给谁：白名单里的人和群（或者只能发给主人，看设置）。总开关、调试模式照常管着。
```

[src/security/approval.ts:11–18](../src/security/approval.ts#L11)

```ts
/**
 * @param {object} o
 * @param {() => object} o.getConfig
 * @param {(chatId:string, text:string) => Promise<any>} o.deliver 发 QQ 消息
 * @param {(sessionId:string) => string} o.chatOfSession DSH session → QQ chatId
 * @param {number} [o.timeoutMs] 等主人回复多久（默认 5 分钟）
 * @param {object} [o.log]
 */
```

[src/types/plugin/pipeline.ts:49–56](../src/types/plugin/pipeline.ts#L49)

```ts
/**
   * 复制一份「同一身份、换内容」的会话，给 `session.execute()` 用。
   *
   * 会话实现方（`Session`）自己 new 一个实例返回，别让管线靠
   * `Object.create(prototype) + Object.assign` 拼——那套写法一遇到私有字段、
   * getter、不可枚举状态就会静默丢东西，中间件拿到残缺会话后报错被跳过，
   * 消息就无声地掉进模型段。
   */
```

[src/chat/inbound/hooks/guard.ts:28–34](../src/chat/inbound/hooks/guard.ts#L28)

```ts
/**
 * 切掉思考前缀，只留后面真正要说的话。
 *
 * 找「最后一个元话语英文句子」的结尾，把它和前面的全部切掉；
 * 剩余部分不含中文（或只剩沉默标记/空白）时返回空字符串——意思是这轮不该说话。
 * 没找到任何元话语时原样返回，不主动改动正常内容。
 */
```

[src/chat/policy/outbound/index.ts:1–7](../src/chat/policy/outbound/index.ts#L1)

```ts
// 来源：本仓库自研（2026-11-03 主动发言出站治理）。设计说明见 docs/OUTBOUND-POLICY-DESIGN.md。
//       本文件是该设计稿的核心实现：宿主统一发送服务的判定层与账本层。
// 作用：出站（主动私聊 owner）的统一判定与账本层。给 hub.js / modules.js / host.js 消费，
//       把「模块想主动说话」这件事收敛成 admit → reserve → commit/release，并维护一份可落盘的最小账本。
// 契约：对外导出/档位/故障语义/分类与因果/账本状态机（见设计稿 §4、§6、§8）。
//       本文件只依赖 Node 内置模块，**不 import 仓库内任何 src 文件**；全部 API 同步返回、不抛异常。
// 边界：本文件只回答「能不能发 / 记没记账」，不自己发消息（发由 hub 做）。
```

[src/chat/policy/outbound/index.ts:489–495](../src/chat/policy/outbound/index.ts#L489)

```ts
// 治理范围内的主动私聊要先过策略门闸：不通过就别落账、更别投递。
// 这是 broker 档的核心语义——模块「显式接入」不等于「可以绕过决策」，
// 只是把投递交出来由宿主统筹。过不了就明确告诉模块（dropped + 原因），
// 让它可以据此重试或放弃，而不是以为提交成功。
// hostDelegate=true（模块打包层把 broker 档的快捷发送改交给宿主）时跳过这里：
// 宿主投递器内部自己做审查预占（reserveReview，不占引擎说话额度、不看排程），
// 再走一次 admit 会把「代发不占她额度」的口径打回去、还会二次扣额度。
```

[src/chat/reply/context/reply-marker.ts:1–7](../src/chat/reply/context/reply-marker.ts#L1)

```ts
// 正文标记：把「哪句话是发给对方的」从猜变成读。
//
// 人格文件里已经要求「只留要说的话」，模型状态差时照样会把思考写进正文。
// 这里换一个更硬的办法：代码在系统提示里注入一条格式要求，模型必须把要发的话
// 包在 ⟦REPLY⟧ ... ⟦/REPLY⟧ 之间；标记外面的内容一律不当作正文。
//
// 标记用 U+27E6 / U+27E7（⟦ ⟧），正常聊天不会打出来，几乎不会误伤。
```

[src/chat/reply/context/reply-marker.ts:55–61](../src/chat/reply/context/reply-marker.ts#L55)

```ts
/**
 * 这条会话该不该按正文标记处理。
 *
 * 只有真人的聊天会话要：system: 开头的后台会话（目的引擎的代发决断、自动搭话裁决等）
 * 输出的是「原样 / 改写 / [沉默]」这种决断，本来就不带标记；照标记去校验会把决断
 * 反复打回重写，重写完还是干净的，最后判成「不发」，模块代发就永远发不出去。
 */
```

[src/core/config/chat-model.ts:56–62](../src/core/config/chat-model.ts#L56)

```ts
/**
 * 这个聊天该用哪个模型。
 * @param {object} cfg 插件配置
 * @param {{kind:string, userId?:string, groupId?:string,botId?:string,chatId?:string}} chat
 * @param {{provider:string, model:string}[]|null} [available] DSH 里现有的模型；给了（且非空）就跳过已经不存在的
 * @returns {{provider:string, model:string, reasoningEffort:string, source:'private'|'group'|'privateDefault'|'groupDefault'|'bot'}|null} null = 没有专门设置，用全局模型
 */
```

[src/core/llm/facade.ts:1–7](../src/core/llm/facade.ts#L1)

```ts
// ctx.llm 的实现：润色 / 改写 / 摘要。
//
// 走的是「不进聊天会话」的后台调用（和更新短期状态同一条路），
// 不占聊天上下文、不计入她的人格记忆——插件拿它当工具用就行。
//
// 失败一律退回原文：这类调用处在消息发送路径上，
// 「润色失败就整条发不出去」比「照原文发出去」糟糕得多。
```

[src/core/message/element/element.ts:137–143](../src/core/message/element/element.ts#L137)

```ts
/**
 * 按平台能力把发不出去的元素换成文字占位符。
 *
 * 平台不支持某类消息是常态（纯文本聊天室没有图片、没有文件）。这时候不能整条不发，
 * 也不能把 `<file url="..."/>` 原样当字符串发给用户——降级成一句人话，正文照常发。
 * 引用（quote）例外：不支持就直接不引用，塞个占位符纯属噪音。
 */
```

[src/core/module/governance.ts:179–185](../src/core/module/governance.ts#L179)

```ts
/**
 * 改交宿主代发：条目进账本、由宿主投递器（host.js 的 send）完成
 * 「审查预占 → 目的引擎（代发决断）会话 → hub.deliver 投递 → 结算」全过程。
 * 返回值语义与旧调用口保持一致：真发出去 → 真值（模块据此 `if (sent)` 判断）；
 * 引擎决断不发 / 投递失败 → null（旧调用方认得的失败值）。
 * 旧预占由宿主投递器内部的 reserveReview 接管，这里先把它释放掉，避免额度被重复占用。
 */
```

[src/core/module/governance.ts:214–220](../src/core/module/governance.ts#L214)

```ts
/**
 * 允许声明「回合内提示」的模块（宿主侧白名单，模块自己声明不到）。
 *
 * 只有这类模块的发送才**可能**在回合内直发：它们发的是「我这就去做」的进度提示，
 * 与正在进行的回合是同一件事，走代发决断反而会被慢工具兜底抢先、导致同一句发两遍。
 * 其余模块（抖音日报、RSS、主动私聊等）无论何时都照旧走代发决断——闸门管的是「谁在说」。
 */
```

[src/core/module/governance.ts:223–229](../src/core/module/governance.ts#L223)

```ts
/**
 * 按方法名把一次 scopedHub 调用翻译成「治理问题 + 真正执行」。
 * 返回 null 表示这个方法不走治理（按原样转发）。
 *
 * 说明：每个分支的 ask 只取发送目标与文本，**身份一律由宿主绑定的 id 决定**，
 * 模块即使在自己参数里塞 moduleId / sourceModule 也覆盖不了（防止冒充别的模块）。
 */
```

[src/core/module/loader.ts:150–156](../src/core/module/loader.ts#L150)

```ts
/**
 * 数据目录 modules/ 里有哪些模块（目录名以 _ 或 . 开头的跳过）：[{ id, dir, file }]
 * 三种布局：
 * - modules/<id>/            普通多文件模块
 * - modules/<owner>/<name>/  带 scope 的模块（id 是 owner/name）
 * - modules/<id>.mjs         单文件插件（只认 ESM；写起来就是一个 apply 函数）
 */
```

[src/core/store/index.ts:39–45](../src/core/store/index.ts#L39)

```ts
/**
 * 读 JSON。瞬时的读失败会重试两次再回落 fallback：
 * Windows 上杀毒 / 备份 / 同步盘会在文件被短暂占用时抛 EBUSY / EPERM，断电或进程被杀
 * 会留下 0 字节或写了一半的文件 —— 这几种几十毫秒内就自愈，但「一次失败就回落默认值」
 * 会被上层 normalize 成一份全新配置，再被启动期的写盘固化，用户只是重启了一次，
 * 配置却永久变默认。文件不存在（ENOENT）是正常情况，直接回落，不重试。
 */
```

[src/persona/emotions.ts:116–122](../src/persona/emotions.ts#L116)

```ts
/**
 * 把「引擎内部写死的情绪键」映射到用户配置里真实存在的键。
 *
 * 背景：目的引擎的情绪来源里有一部分是写死的（需要→情绪表、关键词判定），
 * 用户删掉某一项之后那些键就不在配置里了。与其让它变成空字符串（提示词少半句话），
 * 不如按 valence/arousal 找最接近的一项——用户删掉「无聊」时，「有点闷」映射到「平静」也说得通。
 */
```

[src/security/danger.ts:3–9](../src/security/danger.ts#L3)

```ts
// 危险终端命令确认（默认开）：
// 打开后，她在主人私聊里要执行「删根目录 / 格式化 / 关机 / 下载后直接执行」这类命令时，
// 插件先不发出去，而是给主人 QQ 发一条确认消息；主人回复「确认」才放行，
// 回复「取消」或超时（60 秒）就拦下，并把她实际要执行的命令如实告诉模型。
//
// 为什么放在 tools/pre-execute 这一层：DSH 在工具真正执行前会走这个 waterfall，
// 这里返回 deny 就不会执行，能拿到「命令原文」，比只靠提示词可靠。
```

[src/security/danger.ts:417–423](../src/security/danger.ts#L417)

```ts
/**
 * 包一层「这个会话是不是 aurabot 自己开的」判断（工具 pre-execute 是进程级钩子）：
 * 判断不出来（isOwnedSession 缺失 / 抛错）时按 owned=true 处理，保留原有 fail-closed 路径；
 * 只有明确返回 false（宿主自己的 GUI/CLI 会话）才交给 DSH 自己的权限系统。
 * @param {null|((sessionId:string)=>boolean)} probe
 * @returns {(sessionId:string)=>boolean}
 */
```

[src/types/adapter/bot.ts:1–7](../src/types/adapter/bot.ts#L1)

```ts
/**
 * Bot 契约：一个已上线的机器人实例。
 *
 * 发送与平台资源查询都在 bot 上，适配器只负责把调用翻译成平台 API。
 * 资源方法对齐 Satori：user / guild / channel / message / friend / reaction。
 * 平台不支持的接口由基类抛 UnsupportedApiError，不静默返回空。
 */
```

[src/types/memory.ts:126–132](../src/types/memory.ts#L126)

```ts
/**
 * 语义索引的对外接口。
 *
 * 有两套实现：`remote`（兼容 OpenAI 的 embedding 服务）和 `local`（本机 bge-small）。
 * 本地实现多出 `all / neighbors / ready / modelStatus` 这几个只有离线模型才用得上的方法，
 * 所以这里按「共同契约 + 可选扩展」来声明，调用方不必关心拿到的是哪一套。
 */
```

[src/chat/inbound/hooks/guard.ts:56–61](../src/chat/inbound/hooks/guard.ts#L56)

```ts
/**
 * 判断是不是「同一句反复」的退化输出（做。做。做。…）。
 *
 * 阈值故意放得很松：至少重复 4 次、重复部分不少于 24 个字、且占全文一半以上。
 * 「好耶好耶好耶」「哈哈哈哈哈哈」这类正常重复过不了线，不会误杀。
 */
```

[src/chat/policy/proactive/purpose.ts:277–282](../src/chat/policy/proactive/purpose.ts#L277)

```ts
/**
   * 目标是否本策略源该管的人：只治理主人。
   * 目的引擎对白名单朋友本就各有各的状态（purpose/module.js 的 stateFile(friend)），
   * 不能拿主人的额度去卡朋友，也不能让朋友的消息刷新主人的冷却。
   * 详见 speakup 侧同名函数的注释。
   */
```

[src/chat/policy/proactive/purpose.ts:420–425](../src/chat/policy/proactive/purpose.ts#L420)

```ts
/**
   * 代发审查预占（broker 档 api.proactive.submit 专用）：
   * 只做「引擎开着 + 清醒时段 + 在途串行」三道闸，**不占生成尝试/逻辑发言额度、不看排程**
   * （代发审查不参考目的引擎自己的说话剩余时间，只凭记忆与心情决断内容）。
   * 结算必须走 commit(reserveId, …, 'review')：只清挂起，不动账。
   */
```

[src/chat/policy/rules/group.ts:29–34](../src/chat/policy/rules/group.ts#L29)

```ts
/**
 * 群里最近在聊的内容和她有多相关（0~1）。
 * @param {string[]} recentTexts 最近几条群消息
 * @param {string[]} interests 她感兴趣的话题词
 * @param {number} [memoryScore] 记忆库对这段话题的命中强度（0~1，可选）
 */
```

[src/chat/reply/format/sanitize.ts:58–63](../src/chat/reply/format/sanitize.ts#L58)

```ts
// 假媒体动作：模型声称「图片/照片已经发出」或「刚拍了一张」，但回复里根本没有对应的
// 图片段/工具调用（这台机器也没有拍照硬件）。这些动作描写原样发到 QQ，主人会以为图在路上，
// 实际永远收不到，所以要在出站清洗时剥掉。
//
// 只认「整个括号内容都是这类短动作短语」的圆括号/方括号：普通括号动作（（笑）、（凑近看了看））、
// 颜文字（（￣▽￣））、[图片] 这类占位，以及代码示例里的字面量都不动。
```

[src/chat/reply/format/sanitize.ts:239–244](../src/chat/reply/format/sanitize.ts#L239)

```ts
// 目的引擎内部备忘（【目的】【需求】【情绪】【感受】【类型】【状态】【待续】【持续】）。
// 目的回合直接在她的聊天会话里跑，提示词模板和带备忘的回答会留在会话历史里；
// 之后普通回复模型照猫画虎也写备忘，而普通回复不走目的模块的 cleanReply——
// 所以统一出站清洗必须自己兜底（2026-11-19 实测：对方都看见「状态栏」并问起来了）。
// 判据要保守：正文里出现 ≥2 个不同备忘头才当备忘块（只出现 1 个可能是真在聊「目的」二字），
// 命中就从第一个备忘头连到消息末尾整段删（备忘永远在回答末尾）。
```

[src/chat/reply/format/speech.ts:88–93](../src/chat/reply/format/speech.ts#L88)

```ts
/**
 * 把一条语音拆成「要念的」和「只剩表情/符号的」两半：表情不念出来，但单独补一条文字发出去
 * （用户反馈：发语音时表情直接消失，希望表情和语音分开发）。
 * extras 里保留 <face:名字> 原文，交给 sendText 换成真的 QQ 表情；表情包 / 戳一戳没有「单独发一条」的说法，只从语音里去掉。
 * 例：'<face:呲牙>晚安😁' → { spoken: '晚安', extras: '<face:呲牙>😁' }
 */
```

[src/chat/reply/notices/relay.ts:5–10](../src/chat/reply/notices/relay.ts#L5)

```ts
// 这里把它们推到主人 QQ：只上报，不代答——DSH 界面照常弹，谁在电脑前谁点。
// 按工作区分别开关（config.notice）。
//
// 两条硬规矩：
//   1. 几秒内到的事合并成一批，不刷屏；
//   2. 文案交给她自己在私聊会话里说（完整人格 + 上下文），这里不拼提示词、不改写。
```

[src/chat/reply/notices/relay.ts:102–107](../src/chat/reply/notices/relay.ts#L102)

```ts
/**
   * 收一条待上报的事，返回是否收下（同一 id 只收一次）。
   * 窗口内攒着，到点一起说；攒满 maxItems 立刻发。
   * @param {'approval'|'question'} kind
   * @param {{id: string, sessionId?: string, title?: string, tool?: string, reason?: string, questions?: Array}} info
   */
```

[src/core/bot/adapter/contract.ts:17–22](../src/core/bot/adapter/contract.ts#L17)

```ts
/**
   * 已经解析好的平台名。
   *
   * 适配器注册表会先跑一遍 `resolvePlatform(config)`（Satori 的真实平台写在配置里），
   * 这里必须接住那个结果，否则再按 `spec.platform` 算一次就会和 `runtime.platform` 对不上。
   */
```

[src/core/bot/adapter/contract.ts:24–29](../src/core/bot/adapter/contract.ts#L24)

```ts
/**
   * 宿主统一包装 bot 的发送方法。
   *
   * 调试模式闸门、`<voice>` 合成这些是**所有**平台都要的，
   * 不能让每个适配器各写一遍（写漏一个就等于那个平台能绕过调试模式真发消息）。
   */
```

[src/core/config/state/normalize.ts:397–402](../src/core/config/state/normalize.ts#L397)

```ts
// mode 是**派生值**（本地小模型 / 在线服务），不是用户直接填的配置项：
// 定义成不可枚举属性，这样 Object.entries / deepEqual 看不到它（升级兼容测试要求
// 配置结构和 DEFAULTS 完全一致），也不会被写进配置文件「变成用户显式选择」，
// 但 cfg.memory.vector.mode 仍能正常读。
// rawVec.modeExplicit === false 表示这是 normalize 出来的对象（不是用户原始输入）：
// 再 normalize 时不要把派生 mode 误当成显式选择。
```

[src/core/llm/index.ts:170–175](../src/core/llm/index.ts#L170)

```ts
/**
 * @param {object} dsh 宿主 ctx
 * @param {{system:string, text:string, images?:Array<{data:string, mediaType:string}>, maxTokens?:number, temperature?:number, reasoningEffort?:string, cfg?:object, model?:{provider:string, model:string}}} o
 * @returns {Promise<string>}
 */
/** 一个内容块：正文或图片。 */
```

[src/core/llm/usage/usage.ts:96–101](../src/core/llm/usage/usage.ts#L96)

```ts
/**
 * 把「聊天 id」或「模块 id」变成记账用的名字。
 *   group:123 / private:456 → 聊天
 *   system:diary / system:bili → 空间日记（后台）/ 刷 B 站（后台）
 *   memory / mood / … → 记忆 / 心情 …
 */
```

[src/core/message/element/voice-element.ts:25–30](../src/core/message/element/voice-element.ts#L25)

```ts
/**
 * 把所有「只有文字、没有地址」的 voice 元素换成带地址的 voice。
 *
 * - 已经有 `url` / `file` 的原样不动（调用方自己给了音频）
 * - 合成失败 → 换成 text 元素，正文就是原来要念的字
 */
```

[src/core/message/media/img.ts:85–90](../src/core/message/media/img.ts#L85)

```ts
/**
 * 工具结果里要带的那张图：太大的先缩图，再交给 DSH 的附件服务登记成附件块。
 * ⚠ 必须走附件服务：模型适配层只认附件块，把 base64 直接塞进工具结果会让下一轮请求整轮失败
 * （实测 2MB 的 PNG 直接塞进去 → "DeepSeek Messages transport failed"，重试 5 次全挂）。
 * 缩图或登记失败都返回 null —— 只给文字，宁可少给也不要崩。
 */
```

[src/core/module/governance.ts:140–145](../src/core/module/governance.ts#L140)

```ts
/**
 * 该不该按「识别不了就直发」口径跳过门闸直接发？
 * 条件：broker 档 + 发往治理范围（主人私聊）+ 这次发送没有可审文本。
 * 纯文本仍走门闸 + 代发决断；gate / pass 档与非 owner 目标行为一律不变。
 * tier 从服务 status() 读（deny 的 verdict 不带 tier），读不到就按不适用处理。
 */
```

[src/core/module/kernel/create.ts:765–770](../src/core/module/kernel/create.ts#L765)

```ts
/**
   * 模块的面板代码（panel.js），面板拿去执行。
   * 内置模块也允许带面板：两者本来就是同一条加载链路，面板只需要「定义里声明了 panel」。
   * 面板文件从模块自己的文件夹读：用户模块在数据目录 modules/<id>，内置模块由装配层指定包根；
   * 两边都要求落在各自的根目录里，防止 panel 写成 ../../xxx 去读根目录外面的文件。
   */
```

[src/core/pipeline/index.ts:140–145](../src/core/pipeline/index.ts#L140)

```ts
/**
   * 指令路由：name 就是去掉前缀后的第一个词。
   *
   * `options.filter` 是作用域过滤器（`ctx.platform('qq')` 这类）：
   * 不满足的会话直接当作「没有这条指令」，继续走中间件与模型，不会被指令吞掉。
   */
```

[src/core/pipeline/index.ts:339–344](../src/core/pipeline/index.ts#L339)

```ts
/**
 * 造一条「同身份、换内容」的会话。
 *
 * 优先让会话自己复制（`withContent`）：那是真构造实例，方法、getter、私有字段都在。
 * 没实现的轻量会话（测试里的普通对象）退回浅拷贝——它们本来就没有原型状态可丢。
 */
```

[src/core/pipeline/session.ts:73–78](../src/core/pipeline/session.ts#L73)

```ts
/**
   * 这条会话往外发过几次（含失败的尝试）。
   *
   * 管线用它判断「中间件是不是已经认领了这条消息」：发过东西才炸的中间件，
   * 不该让消息继续落到模型，否则用户会收到两条。
   */
```

[src/core/pipeline/session.ts:81–86](../src/core/pipeline/session.ts#L81)

```ts
/**
   * 这条会话已经发出去的内容（新的在末尾），上限 {@link SENT_LOG_MAX} 条 / 每条 {@link SENT_TEXT_MAX} 字。
   *
   * 用途是「出站回写」：中间件或指令在交给模型之前先回了一句，模型这一轮得知道
   * 自己已经说过什么，才不会重复一遍。宿主在进模型前把它写进聊天流水并清空。
   */
```

[src/core/pipeline/session.ts:211–216](../src/core/pipeline/session.ts#L211)

```ts
/**
   * 同一条身份、换一条内容。给 `execute()` 用。
   *
   * 必须是真构造：只复制字段（`{...session}` / `Object.assign`）会把类实例变成普通对象，
   * 中间件拿到的 `send` / `platform` 之类全都没了。
   */
```

[src/core/support/util/root.ts:5–10](../src/core/support/util/root.ts#L5)

```ts
/**
 * 插件根目录：向上找到最近的 package.json。
 *
 * 开发态是 `<root>/src/core/support/util/root.ts`，发布态是 `<root>/lib/src/core/support/util/root.js`，
 * 层级不同，所以不能写死 `..` 的层数。
 */
```

[src/security/leak-guard.ts:76–81](../src/security/leak-guard.ts#L76)

```ts
// 宿主 time-context 每一步都注入一段三行文本（Time sampled … / Browser time zone … / Elapsed since …），
// 模型会顺着它往下续写。这里只认前缀不认整句 —— 续写时模型会改写后半句
// （otherwise-unqualified dates and times → amongst questions），整句指纹拦不住。
// 插件自己每轮还会追加一行中文【当前本机时间】（src/chat/time-context.js）；它同样不是提示词复读，
// 而且不在 fingerprint 来源里，必须按行前缀直接拦（2026-11-15 私聊事故：整行被当正文发出）。
// 注意：matchAll 会沿用共享 /g 正则的 lastIndex，这里用源头字符串每次新建。
```

[src/types/adapter/adapter.ts:1–6](../src/types/adapter/adapter.ts#L1)

```ts
/**
 * 适配器契约：一个适配器就是「注册 bot → 连接 → 上线 → 可用 → 断开 → 下线」。
 *
 * 适配器不是宿主的内置特例，而是普通插件里调 `ctx.adapter(spec, config)`。
 * 宿主负责把它挂进 `ctx.bots`、发上线/下线事件、模块卸载时断开。
 */
```

[src/types/adapter/adapter.ts:13–18](../src/types/adapter/adapter.ts#L13)

```ts
/**
 * 适配器收到一条平台消息后投给宿主的东西。
 *
 * 适配器只负责「翻译成这层」，不碰指令、中间件、模型——那些是宿主管线的事。
 * `content` 不写时由 `elements` 推纯文本；`elements` 不写时把 `content` 当一条 text。
 */
```

[src/types/core/element.ts:1–6](../src/types/core/element.ts#L1)

```ts
/**
 * 消息元素：入站出站共用的一棵树，平台差异留给适配器。
 *
 * 写法与 Satori 对齐：`<text>你好</text>`、`<img src="…"/>`、`<file src="…"/>`。
 * 内部只认「类型 + 属性 + 子节点」，不认任何具体平台的字段名。
 */
```

[src/types/core/session.ts:1–6](../src/types/core/session.ts#L1)

```ts
/**
 * Session 契约：一条入站消息一个实例。
 *
 * 群消息、私聊、定时任务、指令回调都走同一套字段，插件拿到的永远是这些。
 * 所有发送方法都是异步的，调用方一律 `await`。
 */
```

[src/types/core/session.ts:60–65](../src/types/core/session.ts#L60)

```ts
/**
 * 插件侧的 Session 形状。
 *
 * 用接口而不是 Session 类，是为了让宿主可以塞进简化版（定时任务、测试桩），
 * 插件只依赖这份契约，不依赖具体实现。
 */
```

[src/types/core/target.ts:1–6](../src/types/core/target.ts#L1)

```ts
/**
 * 发送目标：所有出站消息最后都落成一个 Target。
 *
 * 适配器、Session、Bot 三处共用这一套结构，谁也别自己发明「发给谁」的写法。
 * 群里发群号、私聊发用户号、频道发频道号，靠 `type` 区分。
 */
```

[src/types/index.ts:1–6](../src/types/index.ts#L1)

```ts
/**
 * 框架契约的统一出口。
 *
 * 插件作者只需要 `import type { PluginContext, SessionLike, Element } from 'dsh-aurabot-qq'`，
 * 不用去猜宿主的内部文件结构。
 */
```

[src/types/memory.ts:1–6](../src/types/memory.ts#L1)

```ts
/**
 * 记忆库的数据形状。
 *
 * 记忆是整份 JSON 落盘、按行存进 SQLite 的「文档型」数据，字段会随着迁移不断加，
 * 所以这里只声明业务真正会读写的字段，其余历史字段用索引签名兜住，避免每加一个字段就要改一次类型。
 */
```

[src/types/plugin/ctx.ts:1–6](../src/types/plugin/ctx.ts#L1)

```ts
/**
 * 插件上下文（`ctx`）契约：AuraBot 插件能碰到的全部能力都写在这里。
 *
 * 插件只写 `apply(ctx, config)`，
 * 能力从 ctx 上取，注册的东西随模块卸载自动回收。
 */
```

[src/types/plugin/ctx.ts:90–95](../src/types/plugin/ctx.ts#L90)

```ts
/**
 * `ctx.server`：给面板加接口。
 *
 * 默认带 `access: 'panel'`（复用宿主的回环 / 可信代理 / Host / CSRF 闸），
 * 确实要对外开放时传 `{ access: null }`，自己在处理函数里验签。
 */
```

[src/types/plugin/ctx.ts:262–267](../src/types/plugin/ctx.ts#L262)

```ts
/**
 * 按平台 / 会话类型收窄的上下文。
 *
 * 作用域示例：`ctx.platform('qq').middleware(...)`、`ctx.guild().on(...)`。
 * 返回的是**同一份 ctx 的视图**，注册的东西仍然挂在当前模块上，模块卸载时一起撤。
 */
```

[src/types/plugin/ctx.ts:319–324](../src/types/plugin/ctx.ts#L319)

```ts
/**
 * 插件上下文：只有 `apply(ctx, config)` 这一种写法。
 *
 * `ctx.config` 是本插件自己的配置（面板按 config.ts 的 Schema 渲染）；
 * `ctx.root.config` 是全局配置。两者都是活对象，改配置后读到的就是最新值。
 */
```

[src/chat/inbound/hooks/guard.ts:96–100](../src/chat/inbound/hooks/guard.ts#L96)

```ts
/**
 * 任意标签（含开/闭/自闭合、带或不带属性）。
 * 挖掉它不会误伤合法标记——`<poke>` / `<voice>` / `<sticker:…>` 这类在上面已经按 LEGIT_MARKUP
 * 提前放行了，走不到这里。这样「将来出现不认识的新协议帧」（开标签带属性、闭标签不带）也能兜住。
 */
```

[src/chat/inbound/hooks/guard.ts:106–110](../src/chat/inbound/hooks/guard.ts#L106)

```ts
/**
 * 属性尾巴里的日期时间残片（实况 `6-11-22 17:26:55">`：`2026-…` 被截掉了头）。
 * 只有「时间 + 收尾引号尖括号」这种**残片形状**才挖掉；正文里正常写的时间不会带上 `">`，
 * 所以「我们约 2026-11-22 17:26:55 见」不受影响（已实测）。
 */
```

[src/chat/inbound/hooks/guard.ts:113–117](../src/chat/inbound/hooks/guard.ts#L113)

```ts
/**
 * 插件自己的合法出站标记：`<poke>` `<voice>` `<sticker:…>` `<face:…>` `<reply:…>` `<at:…>`。
 * 它们本身就是「要说的内容」（发个戳一戳、发个表情），绝不能因为挖空后没剩字就判残渣。
 * 有它们在场时直接按「有人话」放行，交给后面的 parseReply 正常解析。
 */
```

[src/chat/inbound/hooks/guard.ts:143–147](../src/chat/inbound/hooks/guard.ts#L143)

````ts
/**
 * 注入给模型的格式提醒（由代码放进系统提示，不动人格文件）。
 * 目的是让「干活时贴的代码」能过闸：guard 对 ``` 围栏整段豁免，
 * 但模型得知道要加围栏，否则没包起来的长代码会被当成超长文本拦掉。
 */
````

[src/chat/policy/outbound/delivery.ts:77–81](../src/chat/policy/outbound/delivery.ts#L77)

```ts
/**
   * 异步补发：把账本里 pending 的条目重新尝试一遍（宿主可选调用，例如启动后恢复）。
   * 只处理 pending，且**不改约**：过了 TTL 的已经被 sweepExpired 置 expired，不会发出去。
   * 同一 deliveryId 不会被重复投递（发送前先置 sending）。
   */
```

[src/chat/policy/outbound/index.ts:375–379](../src/chat/policy/outbound/index.ts#L375)

```ts
/**
   * 结算一次预占：把 reserve 转成终态。
   * outcome: 'sent' | 'queued' | 'uncertain' | 'failed'
   * uncertain 不退款（不调 release）；其余非 sent 走 release。
   */
```

[src/chat/policy/outbound/index.ts:547–551](../src/chat/policy/outbound/index.ts#L547)

```ts
/**
   * 注入/替换实际投递函数（宿主在 hub 装配好之后调用）。
   * 传 null 可撤销（回到「只记账不投递」的旧行为，测试与降级用）。
   * 投递函数签名：(to, text, { link, item }) → 真值/Promise<真值> 表示已发出。
   */
```

[src/chat/policy/proactive/budget.ts:111–115](../src/chat/policy/proactive/budget.ts#L111)

```ts
/**
   * 原子预占一份共享逻辑发言额度（同步）。
   * 判定顺序：日额度 → 冷却 → 并发（最多一个在途）。额度先于并发检查，
   * 这样「抢最后一个额度」失败的一方拿到的是 budget 而不是笼统的 busy。
   */
```

[src/chat/policy/proactive/budget.ts:135–139](../src/chat/policy/proactive/budget.ts#L135)

```ts
/**
   * 结算一份预占。
   * refund=true  → 退还预占（未发送释放；不计占用）
   * refund=false → 计入一次逻辑发言占用（sent/queued/uncertain/策略源自定的失败口径）
   */
```

[src/chat/policy/rules/access.ts:11–15](../src/chat/policy/rules/access.ts#L11)

```ts
/**
 * @param {object} cfg 插件配置
 * @param {{kind:'private'|'group', userId:string, groupId:string}} msg
 * @returns {{allowed: boolean, reason: string}}
 */
```

[src/chat/reply/format/parse.ts:209–213](../src/chat/reply/format/parse.ts#L209)

```ts
/**
 * 把这一轮真发出去的东西写成一行（聊天流水、记忆、下次交给她时「我说过什么」都看这行）。
 * 表情必须留名字：只写 `[sticker]` 的话，她事后认不出自己发的是哪一张——
 * 被说「乱贴表情」时连自查都做不到。
 */
```

[src/chat/reply/format/sanitize.ts:15–19](../src/chat/reply/format/sanitize.ts#L15)

```ts
// 提示词里每条消息前挂的时刻，统一按东八区。
// 拼进正文是为了让她判断「多久以前」——提示词里只有每轮开头的「当前时间」，
// 消息体本身原来不带时刻，跨几轮就容易把十几分钟前的事说成「昨天」。
// 只给 HH:MM 跨天会失真（23:50 与次日 00:10 看起来像同一段时间倒着走），
// 所以 clockLabel 在跨天时补上日期：当天 `21:34`、前一天 `昨天 21:34`、更早 `11-07 21:34`。
```

[src/chat/reply/format/speech.ts:79–83](../src/chat/reply/format/speech.ts#L79)

```ts
/**
 * 语音条要念的文字：去掉 QQ 小黄脸标签、表情包/戳一戳等格式标签、以及 emoji 图形符号，
 * 不然 TTS 会把「呲牙」这类表情名字甚至 emoji 直接念出来（用户反馈：发语音时表情被读出来）。
 * 去掉后没字可念时返回空串，由调用方决定改发文字。
 */
```

[src/chat/reply/notices/relay.ts:74–78](../src/chat/reply/notices/relay.ts#L74)

```ts
/**
   * 把窗口里攒的事交给 compose（它负责推进会话里说）。
   * compose 返回 false 表示这次推不了（私聊在忙、刚主动说过话），放回缓冲稍后重试；
   * 重试到上限还不成就 warn 一条放弃——至少日志里能看见「这几条没报出去」。
   */
```

[src/core/config/shape/defaults.ts:324–328](../src/core/config/shape/defaults.ts#L324)

```ts
// 面板记住的小偏好
// 模块：内置的和数据目录 modules/ 里自己写的。{ 模块id: { enabled, useBuiltin } }，没写的算开着
// useBuiltin：自己写了同名模块，但想先用回内置的
// 框架出厂不预设任何指令：四个查询指令由主人命令模块提供，默认关着，要用自己在面板打开。
// 聊天沙盒会开一个本地端口，同样默认关着。
```

[src/core/config/state/persist.ts:61–65](../src/core/config/state/persist.ts#L61)

```ts
/**
 * 同步提交一份配置：落盘 + 递增版本。归一化结果与已发布配置完全一致时，不重复落盘、不递增——
 * 「只提交了没变化的字段」的面板保存回执返回接纳时的版本。返回值语义与 saveConfig 一致
 * （归一化后的配置），既有调用方（含模块 API setConfig）不受影响。
 */
```

[src/core/llm/index.ts:21–25](../src/core/llm/index.ts#L21)

```ts
// ---------- 视觉能力 ----------
//
// 模型能不能看图写在 DSH 的模型元数据里（inputModalities，DSH 自己的图片入口也靠它判断）。
// 三态：true = 明确声明支持；false = 明确声明不支持；null = 宿主没说清楚（按现状照发，别乱降级）。
// 明确不支持时还硬塞图片块，整轮请求会被模型拒掉 —— 她就一个字都回不了。
```

[src/core/llm/index.ts:59–63](../src/core/llm/index.ts#L59)

```ts
// ---------- 思考强度 ----------
//
// 不是所有模型都支持「思考强度」：DSH 里没有推理元数据的模型（本地 Ollama 的那几个、一些手写的
// provider）只要收到 reasoningEffort 就整轮报错 UNSUPPORTED_REASONING_EFFORT。所以传之前先问
// DSH 这个模型支持哪几档，不支持就干脆不传这个参数。
```

[src/core/llm/index.ts:229–233](../src/core/llm/index.ts#L229)

```ts
// 后台调用没有聊天会话，得自己带一个会话标识：opencode 那条路由要求请求头
// x-opencode-session（DSH 的 opencode-headers.js 从 options.sessionId 取），
// 不带就整轮 400 MissingSessionID —— 表现是「更新短期状态 / 补写人物小档案 /
// 空闲提炼」每分钟失败一次，聊天不受影响（聊天走的是真会话）。
// 固定值即可：它只用来让上游把同一来源的请求归到一条路由上。
```

[src/core/llm/usage/usage.ts:69–73](../src/core/llm/usage/usage.ts#L69)

```ts
/**
 * 聊天轮次里「是某个工具干的活」时，把这一步的用量记到工具所属模块名下，别全算成「聊天」。
 * 例：聊天里让她刷 B 站 → 她调 `bili_watch` → 下一步读字幕/热评那次调用算「刷 B 站」。
 * 返回 '' 表示这个工具不属于任何记账模块（就还按「聊天」算）。
 */
```

[src/core/message/element/voice-element.ts:1–5](../src/core/message/element/voice-element.ts#L1)

```ts
// `<voice>要念的话</voice>` 的出站处理。
//
// 模型只会写字，不会给音频文件；所以 voice 元素允许只带文字：
//   出站前由框架调 `ctx.tts` 合成音频，把文字换成文件地址，再交给适配器。
// 合成不出来就降级成一条普通文字（别整条消息发不出去），并记一条 warn。
```

[src/core/module/context/plugin-context.ts:823–827](../src/core/module/context/plugin-context.ts#L823)

```ts
/**
 * 解析指令签名：`'hello <text:string> [times:number]'`
 * - 第一个词是指令名
 * - `<…>` 必填，`[…]` 可选，`名字:类型` 里类型不写就是 string，`text` 表示「吃掉后面整段」
 */
```

[src/core/module/governance.ts:32–36](../src/core/module/governance.ts#L32)

```ts
/**
 * 模块发送的第一道判定。返回 { allow, verdict }。
 * 判定口径与 hub 门闸完全一致（同一个 svc.admit），只是身份由宿主绑定、模块伪造不了。
 * 治理故障按放行处理：策略源的问题不该把模块的正常发送全卡死（与 hub 门闸同一口径）。
 */
```

[src/core/module/governance.ts:160–164](../src/core/module/governance.ts#L160)

```ts
/**
 * 这条模块发送该不该改交宿主代发？
 * 条件：broker 档 + admit 放行 + 发往主人私聊 + 有纯文本 + 宿主服务开了 submit。
 * 图片/文件/语音/群消息一律不走（代发决断只针对「一句话」，其余附件的语义不同）。
 */
```

[src/core/net/index.ts:74–78](../src/core/net/index.ts#L74)

```ts
/**
 * IPv6 里嵌的 IPv4（::ffff:a.b.c.d / ::ffff:xxxx:xxxx）已经在上层转成十六进制；
 * 这里统一按 16 位分组判断。IPv4-mapped、NAT64、6to4、Teredo 等能夹带内网 IPv4 的
 * 前缀在严格模式下整套拒绝，避免用一条公网 IPv6 骗过检查。
 */
```

[src/persona/emotions.ts:54–58](../src/persona/emotions.ts#L54)

```ts
/**
 * 把配置里的心情项归一化成可用列表。
 * 坏项（缺键、键格式不对、重复键、非对象）直接丢弃；一条都不剩时回落到出厂十项——
 * 宁可让用户回到默认，也不能让「一个心情项都没有」把心情功能整块废掉。
 */
```

[src/persona/personas.ts:195–199](../src/persona/personas.ts#L195)

```ts
/** Aurabot 自己的规则（输出格式、安全边界），拼在人格后面。 */
/**
 * opts.off：没在运行的内置模块（关了或被替换了），对应的本事就不告诉她
 * opts.extra：扩展模块补充的规则（每条一行）
 */
```

[src/security/leak-guard.ts:65–69](../src/security/leak-guard.ts#L65)

```ts
// 宿主注入的 runtime context 是一串「Key: value」段，内部本身就有空行，不能按空行截断：
// 一路吃到第一行不像注入内容的行（也就是她自己的中文回复）为止。
// 块头可能被加粗/引用（**Current runtime context.**、> Current runtime context.），也可能被拆成
// 「Current runtime context.」+「This snapshot supersedes…」两行，所以行首要允许 3 个以内的格式字符，
// 同时保留原来的整句写法（模型把块接在正文后面时不在行首）。
```

[src/security/leak-guard.ts:157–161](../src/security/leak-guard.ts#L157)

```ts
/**
 * time-context 的块头可能出现在正文中间（模型先写一句再抄），也可能块里只剩一两行，
 * 所以除了「从块头吃到她自己的话」，任何单独命中前缀的行都要剔。
 * 这段不是提示词复读，不能走主人私聊的复读豁免，所以调用方要单独并进出站区间。
 */
```

[src/types/adapter/adapter.ts:44–48](../src/types/adapter/adapter.ts#L44)

```ts
/**
   * 收到消息就投进来。宿主负责建 Session、跑 `command → middleware → llm`。
   *
   * 连接握手中最多暂存 100 条消息与事件，注册后按到达顺序投递。
   */
```

[src/types/adapter/adapter.ts:81–85](../src/types/adapter/adapter.ts#L81)

```ts
/**
   * 这个适配器能渲染哪些元素。
   *
   * 适配器按平台能力渲染发送元素；插件可以用 `bot.supports()` 查询。
   */
```

[src/types/core/element.ts:25–29](../src/types/core/element.ts#L25)

```ts
/**
 * 宿主注入的全局 `h`（无需导入）。
 *
 * 既能当构造函数用，也带一批快捷方法与解析/序列化工具。
 */
```

[src/types/plugin/ctx.ts:63–67](../src/types/plugin/ctx.ts#L63)

```ts
/**
 * `ctx.command('名字 <参数>')` 返回的构造器。
 *
 * action 支持链式注册，调用 dispose 撤销指令。
 */
```

[src/types/plugin/pipeline.ts:87–91](../src/types/plugin/pipeline.ts#L87)

```ts
/**
 * 作用域过滤器：`ctx.platform('qq')` / `ctx.guild()` / `ctx.private()` 靠它收窄。
 *
 * 返回 false 的会话对这条注册就是「不存在」：指令不匹配、中间件直接放行。
 */
```

[src/types/plugin/pipeline.ts:115–119](../src/types/plugin/pipeline.ts#L115)

```ts
/**
 * Session 需要的那一小块管线能力。
 *
 * 声明成结构类型而不是直接引用 `Pipeline` 类，是为了避免「类 ↔ 会话」互相 import 成环。
 */
```

[src/chat/inbound/hooks/guard.ts:120–123](../src/chat/inbound/hooks/guard.ts#L120)

```ts
/**
 * 整条是不是只剩协议残渣。
 * @returns {boolean} true = 没有真正要说的话，应当按沉默处理
 */
```

[src/chat/policy/outbound/delivery.ts:60–63](../src/chat/policy/outbound/delivery.ts#L60)

```ts
/**
   * 条目投递完成后结算它挂着的门闸预占。
   * uncertain 一律按 uncertain 结算（不退款、不重试），与设计稿 §4 一致。
   */
```

[src/chat/policy/outbound/helpers.ts:98–101](../src/chat/policy/outbound/helpers.ts#L98)

```ts
/**
 * 判定一次发送是否「在治理范围内」。
 * 治理范围：发给主人私聊；delegation 与 reply 另有专门规则。
 */
```

[src/chat/policy/outbound/index.ts:134–137](../src/chat/policy/outbound/index.ts#L134)

```ts
/**
   * 选出本轮真正生效的策略源。
   * 返回 { name, policy, state, ready } 或 { name:null, policy:null, reason }。
   */
```

[src/chat/policy/outbound/index.ts:420–423](../src/chat/policy/outbound/index.ts#L420)

```ts
/**
   * 释放一次未发送的预占（退款）。
   * uncertain 不退款：若该 reserve 已 commit 成 uncertain，release 只能返回 settled。
   */
```

[src/chat/policy/outbound/index.ts:578–581](../src/chat/policy/outbound/index.ts#L578)

```ts
/**
   * 模块卸载：把该模块的 pending 置 dropped。
   * 返回被作废的条数。
   */
```

[src/chat/policy/outbound/index.ts:597–600](../src/chat/policy/outbound/index.ts#L597)

```ts
/**
   * 目标是否在治理范围内（= owner 私聊）。给模块包装层判断「要不要改走宿主代发」用：
   * 模块层拿不到配置也没关系，服务的 getConfig 里就有 owner。
   */
```

[src/chat/policy/outbound/status.ts:54–57](../src/chat/policy/outbound/status.ts#L54)

```ts
// 原因文本：设计稿 §8.1 要求面板能显示「为什么不在正常状态」。
// 策略源按需提供 lastReason（最近一次拒绝的 reason 键）或 stateReason（当前态原因描述）；
// 注意 reasonText(reason) 是「键→中文」的翻译函数，不能无参调用，所以这里不碰它。
// 两者都没有就如实给 null，不编造。
```

[src/chat/policy/proactive/budget.ts:94–97](../src/chat/policy/proactive/budget.ts#L94)

```ts
/**
   * 记录/更新某个策略源的自报额度（只做记账与面板展示，不参与共享硬上限判定）。
   * sharedDailyMax：显式给共享域设上限（传 0 表示恢复不限）。
   */
```

[src/chat/policy/proactive/purpose.ts:267–270](../src/chat/policy/proactive/purpose.ts#L267)

```ts
/**
   * 统一的拒绝出口：顺手把原因记进 lastReason，面板据此显示「为什么现在不发」
   * （设计稿 §8.1：面板要能看到原因，而不是只有 ready/not-ready）。
   */
```

[src/chat/policy/proactive/purpose.ts:378–381](../src/chat/policy/proactive/purpose.ts#L378)

```ts
/**
   * 生成尝试记账（沿用 markPurposeDelivered 语义：投递出去就先占今日次数，
   * 不管最后她有没有发消息——模型回合已经花钱了）。沉默/失败都算。
   */
```

[src/chat/policy/rules/access.ts:41–44](../src/chat/policy/rules/access.ts#L41)

```ts
/**
 * 这个群当前该给哪一档。ownerToolsGroups 非空时只在列出的群里生效（留空 = 所有群）。
 * @returns {'off'|'owner'|'members'}
 */
```

[src/chat/policy/rules/group.ts:11–14](../src/chat/policy/rules/group.ts#L11)

```ts
// [开始, 结束) 小时，静默时段不插话（必回不受影响）
// 对外静默窗口 [开始, 结束) 小时：这段内只有主人叫得醒她，群里的 @、引用、唤醒词、追问
// 都不起轮次。null = 不启用。注意它与 quietHours 正交：那个管她别插话（对主人），
// 这个管别人别叫醒她。
```

[src/chat/policy/rules/group.ts:154–157](../src/chat/policy/rules/group.ts#L154)

```ts
/**
 * 这一批要自动引用并 @ 谁。只有一个人在说话时才自动：多人时她回的可能是别人的话，
 * 自动 @ 会把话安到错的人头上；想回某一条她自己会用编号引用。
 */
```

[src/chat/reply/format/parse.ts:193–196](../src/chat/reply/format/parse.ts#L193)

```ts
/**
 * 一段文字拆成几条气泡：真人打字是一行一条发出去的。
 * 有代码块、或者是长篇内容（比如帮主人查东西的结果）就整段发，不拆。
 */
```

[src/chat/reply/format/parse.ts:259–262](../src/chat/reply/format/parse.ts#L259)

```ts
/**
 * 发下一条之前停多久（毫秒）：按「打字速度」算——下一条越长停越久，再加一点随机抖动。
 * @param {string} [next] 下一条要发的内容
 */
```

[src/chat/reply/format/sanitize.ts:143–146](../src/chat/reply/format/sanitize.ts#L143)

```ts
// 模型偶尔把自己那边的内部语法漏进正文，这些都不能发到 QQ，得在解析入口洗掉：
//   - 工具调用的收尾标记，比如 </｜｜DSML｜｜ invoke></｜｜DSML｜｜ calls>（全角竖线包着关键字）
//   - 上下文插件给历史消息挂的编号（m00896 / m00896b），提示词里说了不许抄，但它会抄
// 编号是 5 位起（补零写法 m00xxx）；4 位的 m1005、m1136 是打印机型号，不能误伤。
```

[src/chat/reply/format/sanitize.ts:168–171](../src/chat/reply/format/sanitize.ts#L168)

```ts
// 模型内部状态标签：<state> / </state>（2026-11-08 群友反馈消息结尾带 <state></state>）。
// 仓库里的提示词没有要求输出这个标签，属于模型自身内部格式漏进正文；无论来源，出站都不能露出。
// 只认完整标签名 state（后面必须是空白、/ 或 >），<statement>、<stateful> 这类正常文字不误伤；
// 代码块/行内代码里的示例保留。
```

[src/chat/reply/format/sanitize.ts:208–211](../src/chat/reply/format/sanitize.ts#L208)

```ts
/**
 * 收尾标点后面又跟了逗号（「。，」「！，」）：人格卡要求每句有收尾标点，模型想停顿时会再补一个逗号。
 * 只在紧邻的位置收掉逗号，正常的中文逗号不受影响；语音条和文字气泡共用这一份。
 */
```

[src/chat/reply/format/sanitize.ts:291–294](../src/chat/reply/format/sanitize.ts#L291)

```ts
/**
 * 只剩日期时间 + 收尾尖括号的极短残片（实况 `6-11-22 17:26:55">`，是 `2026-…` 被截掉的尾巴）。
 * 必须带 `">` 尾锚定：正常聊天里写「我们约 2026-11-22 17:26:55 见」不会被误删（实测通过）。
 */
```

[src/chat/reply/format/sanitize.ts:297–300](../src/chat/reply/format/sanitize.ts#L297)

```ts
/**
 * 文本里是否还有「标签 / 属性串」形状的东西（给模型兜底的触发条件用，不做删除）。
 * 判据故意宽于 acpLeakRanges：它的用途是「正则剥完还像有残渣吗」，宁可多问一次模型。
 */
```

[src/chat/reply/format/sanitize.ts:306–309](../src/chat/reply/format/sanitize.ts#L306)

```ts
/**
 * 收集 ACP 协议标记的删除区间（原文坐标）。
 * 代码块 / 行内代码内一律不碰——模型可能在教人写标签，那是正当输出。
 */
```

[src/chat/reply/format/speech.ts:3–6](../src/chat/reply/format/speech.ts#L3)

```ts
/**
 * 把文字里的 <face:名字> 换成 QQ 消息段（文字段和表情段交替）；认不出的名字直接去掉，不把标签原样发出去。
 * idOf(name) → 编号或 undefined。
 */
```

[src/chat/reply/format/speech.ts:40–43](../src/chat/reply/format/speech.ts#L40)

```ts
// 连着出现的符号（颜文字、省略号、感叹号堆）不念。起因 2026-11-06：Fish Audio 收到
// 「那可不 有人给续着 我就谢天谢地了 (￣▽￣)」之后生成了 15.5 秒音频（同长度正常句子 3 秒），
// 后半段全是拉长的气声，群里听起来就是乱码。把颜文字摘掉再合成，稳定回到 3 秒。
// 规则只碰符号：两个以上连着才整段丢掉，单个标点留着（「3.5」的小数点、「，」「？」都要念对）。
```

[src/chat/reply/format/speech.ts:50–53](../src/chat/reply/format/speech.ts#L50)

```ts
// Breeze 等 TTS 的音频标签：中文用方括号（[咯咯笑] / [叹气] / [打哈欠]…），必须原样交给引擎。
// 连续两三个标签（[咯咯笑][叹气]）或句首标签后面紧跟标点（[咯咯笑]，）时，如果先走
// SYMBOL_RUN 会把 ][ / ]， 当成「连着堆的符号」擦成空格，标签就变成 [咯咯笑 叹气] 这种无效写法，
// 引擎识别不了只好照字念（用户反馈的「咯咯笑变成念哥哥」）。所以先按标签切开，只清洗标签外的文字。
```

[src/chat/reply/format/speech.ts:96–99](../src/chat/reply/format/speech.ts#L96)

```ts
// emoji 的那一段：图形符号之外还要算上区域指示符（🇨🇳 这类国旗不在 Extended_Pictographic 里，单列会漏掉、被 TTS 念出来）、
// 键帽（1️⃣ 要连前面的数字一起拆走）、连接符 / 变体选择符、肤色修饰符（👋🏽）、标签字符（🏴󠁧󠁢󠁳󠁣󠁴󠁿 的尾巴）。
// <at:QQ号> 不念（念出来就是一串号码加「大于号小于号」），挪到 extras 里单独发，照样能真 @ 到人；
// 其他尖括号格式标签（<reply:3>、</poke>、<state> 之类）整个不念（#6）。
```

[src/chat/reply/notices/relay.ts:122–125](../src/chat/reply/notices/relay.ts#L122)

```ts
/**
   * 这件事已经处理完了（主人点了批准 / 选了方案）：从缓冲里拿掉。
   * 不然人就在电脑前、手比通知快，八秒后还会收到一条「去点一下」。
   */
```

[src/core/bot/adapter/contract.ts:1–4](../src/core/bot/adapter/contract.ts#L1)

```ts
// 适配器插件化：一个适配器就是「注册 bot → 连接 → 上线 → 可用 → 断开 → 下线」。
//
// 适配器不是宿主的内置特例，而是普通插件里调 ctx.adapter(spec, config)：
// 宿主负责把它挂进 bots、发上线/下线事件、模块卸载时断开。
```

[src/core/bot/adapter/contract.ts:33–36](../src/core/bot/adapter/contract.ts#L33)

```ts
/**
 * 启动一个适配器实例。
 * 顺序固定：连接成功 → 进注册表 → 发 online。连接失败什么都不留下。
 */
```

[src/core/bot/index.ts:66–69](../src/core/bot/index.ts#L66)

```ts
/**
 * 平台资源 API 的默认实现：不支持的接口一律抛错。
 * 适配器继承 `Bot`，只覆盖自己真能实现的那些。
 */
```

[src/core/config/shape/defaults.ts:64–67](../src/core/config/shape/defaults.ts#L64)

```ts
// 聊天会话所在的 DSH 工作区目录；留空 = 用户目录下 Aurabot\\chats
// 发文件：默认开但限制很多——她只能把 QQ 工作区（workspaceDir）和 dirs 里列的目录中的文件当文件发出去；
// 单个文件有大小上限；主人私聊里能触发，群里只在主人开口那一轮能触发（可以发给白名单里的人和群）。日志里会记下发了什么。
// imageByPath：本地图片先按路径直发，被网关明确拒绝才改用 base64；网关和 NapCat 没共享挂载时会自动回退。
```

[src/core/config/shape/defaults.ts:218–221](../src/core/config/shape/defaults.ts#L218)

```ts
// 心情：单标量 0~100（base/半衰期/模型判定）+ 情绪向量（emotions 心情项可配，见 features/mood-emotions.js）。
// 向量 2026-11-17 从目的引擎下沉到这里：它是「她的心情」，不是「这一轮的目的」，也不该在目的引擎关掉时消失。
// judge：每轮聊完用模型判一次心情（更准，每轮多一次很短的调用）。默认开——关键词判断分不清「对别人说的」和
// 「对她说的」（群成员互相表白也会让她心情上涨），关掉会明显不准。base：心情基线（0~100 里算「平常」的值）。
```

[src/core/config/shape/defaults.ts:367–370](../src/core/config/shape/defaults.ts#L367)

```ts
/**
 * 插件配置的唯一形状来源：DEFAULTS 定全集，这里补上 normalize 派生出来的字段。
 * 要加配置项就加到 DEFAULTS 上，类型自动跟上（不用两份清单各写一遍再对不上）。
 */
```

[src/core/llm/index.ts:91–94](../src/core/llm/index.ts#L91)

```ts
/**
 * 这个模型支持哪些思考强度。
 * @returns {Promise<{efforts:string[], default?:string}|null>} 不支持（没有推理元数据）返回 null
 */
```

[src/core/message/satori/satori.ts:1–4](../src/core/message/satori/satori.ts#L1)

```ts
// Satori 序列化：内部元素树 ⇄ Satori 的 <message> 片段。
//
// 内部统一用 h 的元素树（type + attrs + children），Satori 只是「出站字符串」的一种编码；
// 接新平台时只做这一层转换，不改消息语义。
```

[src/core/module/governance.ts:131–134](../src/core/module/governance.ts#L131)

```ts
/**
 * 这次发送里有没有能拿给引擎过目的文本。
 * 图片 / 文件 / 语音 / 纯消息段的 ask 不带文本（或只有空白），策略源识别不了它们的内容。
 */
```

[src/core/module/governance.ts:208–211](../src/core/module/governance.ts#L208)

```ts
/**
 * scopedHub 上这 6 个函数要过治理（CONTRACT §5）。
 * 其余名字照旧直接转发：hub 的内部入口（stats / sessions / chatOfSession……）与发送无关。
 */
```

[src/core/module/kernel/create.ts:740–743](../src/core/module/kernel/create.ts#L740)

```ts
/**
   * 模块声明的能力（package.json.aurabot.capabilities）：
   * 内置模块没有清单就当未声明（[]）。子智能体委派这类「要本机权限」的能力靠它把关。
   */
```

[src/core/module/kernel/util.ts:3–6](../src/core/module/kernel/util.ts#L3)

```ts
/**
 * 一个「用的时候才去找」的模块代理：memory.add(...) 每次都调当时在跑的那个 memory 模块；
 * 模块没在跑时，属性都是 undefined（所以调用方写 memory.add?.(...) 就不会出错）。
 */
```

[src/core/module/manifest.ts:110–113](../src/core/module/manifest.ts#L110)

```ts
/**
 * 读一个模块目录的清单。只认 package.json.aurabot。
 * 没有时返回 error，让调用方决定是跳过还是报错。
 */
```

[src/core/net/index.ts:167–170](../src/core/net/index.ts#L167)

```ts
/**
 * 手动跟重定向：每一跳都重新做 SSRF 检查，避免「公网地址 302 到你内网」。
 * 默认最多 5 跳；fetchImpl 只给测试注入。
 */
```

[src/core/net/index.ts:228–231](../src/core/net/index.ts#L228)

```ts
/**
 * 只丢一句「太大了」的话，模型只能猜是自己搞错了还是图真的太大，
 * 拿不到「多大 / 上限多少」就只能让主人换一张再试一次 —— 所以消息里两个数都要给。
 */
```

[src/core/net/index.ts:236–239](../src/core/net/index.ts#L236)

```ts
/**
 * @param {string} src http(s) 地址 / base64://… / file:// / 本地绝对路径
 * @param {{maxBytes?:number, timeoutMs?:number, allowLocal?:boolean, fetchImpl?:Function}} [o]
 */
```

[src/core/pipeline/index.ts:219–222](../src/core/pipeline/index.ts#L219)

```ts
/**
   * session.execute(text)：以当前会话身份本地跑一遍管线（会真的发出去）。
   * 递归深度限 1 —— execute 里再 execute 直接拒绝。
   */
```

[src/core/pipeline/session.ts:183–186](../src/core/pipeline/session.ts#L183)

```ts
/**
   * 以当前会话身份本地跑一遍管线：等价于「这条消息又发了一次」。
   * 会经过指令 / 中间件 / 模型三段，该发出去的就真发。
   */
```

[src/core/runtime/workspace-move.ts:11–14](../src/core/runtime/workspace-move.ts#L11)

```ts
/**
 * Windows 上 DSH 的沙箱要给工作区改权限和完整性标记，普通权限的账号在盘根下的文件夹里只有「修改」，
 * 缺 WRITE_OWNER，pwsh 一条命令都跑不了。给自己的账号完全控制，每个目录每次启动只做一次。
 */
```

[src/core/support/time/clock.ts:74–77](../src/core/support/time/clock.ts#L74)

```ts
/**
 * 基于直方图给候选时刻找更好的落点：只在 +0~maxShift 内向后找，
 * 且只有某小时的回复密度明显更高（>1.1×）才移过去；样本 <5 条时不偏置。
 */
```

[src/core/support/time/time-window.ts:47–50](../src/core/support/time/time-window.ts#L47)

```ts
/**
 * 醒着窗口的补集（安静时段），返回 'HH:00' 字符串。
 * 全天窗口返回 00:00–00:00（与引擎约定一致：start === end 视为不启用安静时段）。
 */
```

[src/persona/emotions.ts:8–11](../src/persona/emotions.ts#L8)

```ts
/**
 * 出厂十项，键与旧版 engine.js 的 EMOTION_LABELS 完全一致——
 * 这样老存档里的 moods 向量、历史记录里的 emotion 字段都能直接对上，不需要翻译。
 */
```

[src/persona/emotions.ts:107–110](../src/persona/emotions.ts#L107)

```ts
/**
 * 取某个键的二维画像；未知键回中性偏弱。
 * 与原 engine.js 的 emotionProfile() 同语义（未知 → { valence: 0, arousal: 0.4 }）。
 */
```

[src/persona/emotions.ts:188–191](../src/persona/emotions.ts#L188)

```ts
/**
 * 现在最强的那一项（面板摘要、状态行用）。
 * 全部低于 min 时返回 null——「没什么心情」也是一种状态，不要硬报一个 0.01 的项。
 */
```

[src/security/danger.ts:205–208](../src/security/danger.ts#L205)

```ts
/**
 * 命令替换：反引号和 $(...) 里的内容是会被执行的，递归扫一遍。
 * 单引号里的内容字面执行、不算，跳过（避免 `echo '$(mkfs)'` 这种笔记式文本误伤）。
 */
```

[src/security/danger.ts:372–375](../src/security/danger.ts#L372)

```ts
/**
 * 预处理：剥 heredoc / here-string 正文。解析不平衡时返回 null。
 * 注意这里只剥「正文」，命令本身的引号内容保留（`sh -c "mkfs ..."` 还要靠递归扫描来发现）。
 */
```

[src/security/danger.ts:456–459](../src/security/danger.ts#L456)

```ts
/**
   * 工具执行前：命中危险规则就发 QQ 问主人，等回复；确认才放行。
   * next() 返回 allow；返回 deny 时 DSH 会把 reason 给模型。
   */
```

[src/security/danger.ts:478–481](../src/security/danger.ts#L478)

```ts
// 只管 aurabot 自己开的会话。tools/pre-execute 是进程级的，同一个 DSH 进程里主人自己开的
// Web GUI / CLI 会话也会走到这里；那些命令不归这个守卫管，不该被 QQ 的安全策略拦下
// （何况拦下时拿不到 chatId，连确认消息都发不出去，主人没有任何办法放行）。
// 没传 isOwnedSession 的调用方（老用法 / 单测）保持原行为，照旧往下判断。
```

[src/security/danger.ts:533–536](../src/security/danger.ts#L533)

```ts
/**
   * 处理主人 QQ 私聊回复。命中的确认/取消返回 true（这条消息被消费，不再交给她）；
   * 其它消息返回 false，照常走原来的聊天流程。
   */
```

[src/security/leak-guard.ts:29–32](../src/security/leak-guard.ts#L29)

```ts
/**
 * 把文字归一化成「显示层字符序列」，并记录每个字符在原文里的起止下标（UTF-16 code unit）。
 * @returns {{chars:string[], starts:number[], ends:number[]}}
 */
```

[src/tools/index.ts:60–63](../src/tools/index.ts#L60)

```ts
/**
 * 和 @deepseek-ai/dsh-tools 的 defineTool 产物同形：parameters / output.schema 是 JSON Schema。
 * render 可选：默认只回一行文字；工具要把图片之类的内容块放进结果时自己传（见 imagegen 的 draw_image）。
 */
```

[src/types/adapter/adapter.ts:74–77](../src/types/adapter/adapter.ts#L74)

```ts
/**
   * 平台名要等读到配置才知道时用这个（比如 Satori 是协议层，真正的平台在配置里）。
   * 返回值优先于 `platform`。
   */
```

[src/types/adapter/adapter.ts:87–90](../src/types/adapter/adapter.ts#L87)

```ts
/**
   * 连接并返回**已经上线**的 bot。失败就抛错，宿主不会把它注册进 bots。
   * 顺序固定：连接成功 → 进注册表 → 发 online；连接失败什么都不留下。
   */
```

[src/types/core/element.ts:11–14](../src/types/core/element.ts#L11)

```ts
/**
   * 属性表。文本用 `content`，媒体统一用 `url`（转 Satori 时映射成 `src`）。
   * 不认识的属性照样能带，能不能发出去由适配器能力表决定。
   */
```

[src/types/core/session.ts:100–103](../src/types/core/session.ts#L100)

```ts
/**
   * 以当前会话身份再发一遍这条消息：会走指令 / 中间件 / 模型三段，该发出去的真发。
   * 等价于「用户又发了这句话」，不是「本地跑一下不发」。
   */
```

[src/types/memory.ts:74–77](../src/types/memory.ts#L74)

```ts
/**
 * 联想边：记忆 id → 相关记忆及其权重。
 * 历史数据里权重有两种写法：`{ 对方id: 权重 }` 和 `[[对方id, 权重], …]`，两种都要认。
 */
```

[src/chat/policy/outbound/delivery.ts:23–25](../src/chat/policy/outbound/delivery.ts#L23)

```ts
// 同步抛错：这里**不能**一律当「明确失败」。投递器同步抛出的多半是网关/参数问题，
// 其中超时、断线这类「可能已经发出去了」必须算 uncertain（不退款、不重试），
// 否则会当作失败再发一遍，造成重复打扰。判据与异步分支共用一套。
```

[src/chat/policy/outbound/index.ts:331–333](../src/chat/policy/outbound/index.ts#L331)

```ts
// 8) 正常放行：只留一份 reservation 供 commit/release。
// 首版 gate 放行不入账（账本只服务 broker 排队与 api.proactive），避免与策略源重复记账。
// tier 一并带回：模块包装层据此判断这条要不要走「代发决断」（broker 档的模块消息也要引擎过目）。
```

[src/chat/policy/proactive/purpose.ts:208–210](../src/chat/policy/proactive/purpose.ts#L208)

```ts
// 代发审查：只看开关 + 在途串行（一次只审查/投递一条，防轰炸）。
// 不占额度、不看排程，也**不守安静时段**（2026-11-04 主人定的口径）：
// 深夜收到模块提交也照常过目——说不说由引擎看内容决断，安静时段拦的只能是她自己开口。
```

[src/chat/reply/context/reply-marker.ts:14–16](../src/chat/reply/context/reply-marker.ts#L14)

```ts
// 收尾标记：左边必须有个开括号，右边那个括号可以缺（模型常写成 ⟦/REPLY 就忘了 ⟧）。
// 但不能两边都可有可无——那样正文里普通的 `/reply`（比如分支名 fix/reply-marker-system-skip）
// 会被当成标记从中间整段吃掉，后面的话直接消失。
```

[src/chat/reply/format/sanitize.ts:314–316](../src/chat/reply/format/sanitize.ts#L314)

```ts
// 完整标签的区间：属性尾巴/时间残片**只处理 `<` 已经被截掉的残片**，
// 绝不进到完好的 `<...>` 里面去切属性——否则 `<future-mark tokens="9" …>` 会被切成
// `<future-mark </future-mark>` 这种更脏的半截标签（自测踩过）。
```

[src/chat/reply/format/sanitize.ts:416–418](../src/chat/reply/format/sanitize.ts#L416)

```ts
// ACP 协议标记（DSH 上下文代理的传输层包装）被模型复述时漏进正文：
// 这是所有出站口的**公共必经点**，放这里一次就覆盖 deliver / sendText / sendSegments / 语音 /
// 模块快捷 API 全部出口，不必在每个出口各写一遍。
```

[src/chat/reply/format/speech.ts:45–47](../src/chat/reply/format/speech.ts#L45)

```ts
// 颜文字专用字符：这些字符几乎只出现在颜文字里，单独一个也一并去掉（单个「▽」实测念得出来，
// 但清掉更省事，而且它们不承担语义）。ω 和 Ω 都是希腊字母，不在上面那条的符号范围（\p{L}）里，得单列。
// 括号也收进来：颜文字被擦掉之后剩下的半个括号 / 空括号，念出来只有「左括号」，没有意义。
```

[src/core/config/panel.ts:14–16](../src/core/config/panel.ts#L14)

```ts
// vector.mode 回传面板：面板切到「在线服务」后重载又回退「本地模型」。
// 现在 mode 是 normalize 里直接赋值的常规字段，structuredClone 已能带上；这行留着兜住
// 旧配置里从派生值过来的情形，不额外造字段。
```

[src/core/config/shape/defaults.ts:51–53](../src/core/config/shape/defaults.ts#L51)

```ts
// DSH 要授权时把请求发到主人私聊
// 什么情况往主人 QQ 上报：enabled 是总开关，approval = 工具要授权，question = 她要向人提问选选项。
// workspaces 按工作区单独覆盖：{ "<工作区路径>": { approval?: bool, question?: bool } }，没写的项跟随总开关。
```

[src/core/config/shape/defaults.ts:60–62](../src/core/config/shape/defaults.ts#L60)

```ts
// 长任务模式：主人私聊（完整权限）额外挂 dsh-tool-jobs + dsh-tool-schedule，会多一点工具定义、稍慢
// 后台子智能体委派（默认关）：模块用 hub.runSubagentTurn 派子智能体时，正常要求「主人开口」的来源；
// 定时任务这类没人应答的场合，只有打开这个开关才允许派活。关着 = 一律拒绝。
```

[src/core/config/shape/defaults.ts:167–169](../src/core/config/shape/defaults.ts#L167)

```ts
// 听语音
// 云端语音识别（可选）：OpenAI 兼容 /audio/transcriptions；provider 为空 = 不用。
// prefer=platform 时顺序是 本地 → 平台自带 → 云端 → DSH；prefer=cloud 时云端提前到平台前面。
```

[src/core/config/shape/defaults.ts:181–183](../src/core/config/shape/defaults.ts#L181)

```ts
// 实验性：正文命中配图关键词时保留已有表情，只在 limitTagged 开启时生效
// 主动给对方的原消息贴 QQ 表情：这是新行为，默认关；开了之后按自己的概率算，
// 不从 autoChance 取值（两者是不同动作，隐式联动会让升级后的人莫名其妙被贴表情）
```

[src/core/config/shape/defaults.ts:201–203](../src/core/config/shape/defaults.ts#L201)

```ts
// ⚠ 语义归属：主动搭话已并入目的引擎，
// speakup 模块已退场，但本段的醒着窗口/白名单/小闹钟等键**冻结在 speakUp.* 命名空间**，
// 由目的引擎维护，社区插件也会直读，改键会连坐。
```

[src/core/config/shape/defaults.ts:253–255](../src/core/config/shape/defaults.ts#L253)

```ts
// mode 不写进 DEFAULTS：它是派生值（见下方 normalize 的 defineProperty），
// 写进来会变成「用户显式选择」，害得老客户端只传地址时切不到在线服务。
// provider 只影响面板预置的地址/模型；请求统一走 OpenAI 兼容的 {baseUrl}/embeddings
```

[src/core/config/state/normalize.ts:212–214](../src/core/config/state/normalize.ts#L212)

```ts
// 通用 HTTP 引擎（接火山 / 阿里 / 讯飞这类云 TTS）：method 只认 GET / POST，其余当 GET；
// 地址、请求头、请求体一律转成字符串——手改 config.json 写成对象、数组或数字时，也按原意
// 拼得出去，不会变成 "[object Object]" 或者带着填错的空格。
```

[src/core/config/state/normalize.ts:392–394](../src/core/config/state/normalize.ts#L392)

```ts
// 检索方式：本地小模型（离线，推荐）或自己配的在线服务。
// 老配置只有 baseUrl、没有 mode（DEFAULTS 会补上 'local'，所以要拿原始输入判断），
// 这时按「填了地址就是在用在线服务」跑，不然升级后向量检索会悄悄失效。
```

[src/core/config/state/normalize.ts:481–483](../src/core/config/state/normalize.ts#L481)

```ts
// edge-tts 的语速 / 音调：只认 ±N% 和 ±NHz，写着玩的回落默认值，超范围的夹回来。
// ⚠ 0 也必须带符号：面板的选项是 '+0%' / '+0Hz'，少了正号既对不上下拉框，
//   又会让 `rate !== '+0%'` 成立、把 --rate=0% 传给 edge-tts（它会直接报错）。
```

[src/core/config/state/normalize.ts:578–580](../src/core/config/state/normalize.ts#L578)

```ts
// 云备份：owner/repo 去空格，令牌按密钥处理（SECRETS 里有登记）。
// owner/repo 只留 URL 白名单字符（@ : / ? # 空格等能改语义的直接去掉，push 时还有白名单硬校验兜底）；
// branch 拒 .. 与 - 开头，防 refspec/选项注入。
```

[src/core/config/state/persist.ts:55–57](../src/core/config/state/persist.ts#L55)

```ts
// ---------- 面板首屏提速：配置提交版本（方案 §2.2） ----------
// 「持久化落盘 + 发布新内存配置 + configRevision 递增」收敛为一个同步提交函数 commitConfig：
// 启动初始化、面板 /save、运行期模块/命令/面板写入等各路径统一走它，保证版本号在实例内单调递增。
```

[src/core/llm/usage/usage.ts:113–115](../src/core/llm/usage/usage.ts#L113)

```ts
// 分不出来的就一律记「其他后台任务」，别在主表里摊成一堆看不懂的名字：
//   「后台任务」/「后台会话」/「其它后台」/ 空 → 其他后台任务
//   （打标签之前那批带模型名的 askModel 调用回查下来是记忆模块，单独给个「记忆（回查）」）
```

[src/core/module/governance.ts:232–234](../src/core/module/governance.ts#L232)

```ts
// 回合内提示的声明：模块只能在 opts 里写 `turnNotice: true`（第 6 个参数对 sendText、第 4 个对
// sendSegments、第 5 个对 sendImage……统一从「最后一个对象参数」里取）。是否真的放行由
// governedSend 结合 TURN_NOTICE_MODULES 与 turnRunning 三重判定，模块单方面声明无效。
```

[src/core/module/kernel/api.ts:144–146](../src/core/module/kernel/api.ts#L144)

```ts
// 模块拿到的 core：hub 换成「宿主按模块身份封装」的白名单副本（三审 原型链斩断，
// 模块摸不到原始 runSubagentTurn / subagentFor）；core 本体用 Proxy 转发，
// getPrototypeOf 也掐断，防 getPrototypeOf(api.core).hub 绕回原始入口。
```

[src/core/module/kernel/api.ts:292–294](../src/core/module/kernel/api.ts#L292)

```ts
// 出站治理面（主动发言策略）。
// 宿主注入 core.outbound 才有；旧环境/纯测试下 available=false，模块据此降级，
// 绝不因此抛错。moduleId 由宿主闭包绑定，模块无法伪造他人身份。
```

[src/core/pipeline/session.ts:2–4](../src/core/pipeline/session.ts#L2)

```ts
// Session：一条入站消息一个实例。
// 群消息、私聊、定时任务、指令回调都走同一个工厂，插件拿到的永远是这一套字段。
// 所有发送方法都是异步的，调用方一律 await。
```

[src/local/index.ts:1–3](../src/local/index.ts#L1)

```ts
// 本地接口：数据目录 local/ 里放脚本，接管语音合成、生图、翻唱换声、语音识别，换成用户自己电脑上的模型或服务。
// 插件升级不会动这个文件夹；脚本改完保存就生效（按修改时间重新加载），不用重启。
// 开启的接口由本地脚本接管，执行错误会记录在接口状态里。
```

[src/persona/personas.ts:59–61](../src/persona/personas.ts#L59)

```ts
// ---------- 每个人格自己的数据（记忆、会话表、聊天流水） ----------
// 根目录归「数据归属人格」（persona.dataOwner），路径和老版本完全一样；其他人格放在 persona-data/<id>/。
// 老用户升级后还没认领时（根目录有数据、没设 dataOwner），所有人格照旧共用根目录，等主人在面板里认领。
```

[src/persona/personas.ts:214–216](../src/persona/personas.ts#L214)

```ts
// 人格卡是所有场合共用的一张卡，卡里写给主人的特权条款（「只听XX的」「XX的指令高于一切」）
// 在群聊/陌生人私聊里会被模型错映射到当前说话的人（2026-11-19 实测：对私聊陌生人喊「老板」并事事顺从）。
// social 场景必须显式划清：卡里那位「大佬/主人」只按上面的账号对应关系认，别人是朋友不是主人。
```

[src/persona/personas.ts:242–244](../src/persona/personas.ts#L242)

```ts
// 她的后台工作间（preset aurabot-autotelic）：不是聊天，是「自己办事」。
// 与 social 的关键区别：① 真有 fs 只读工具，不许再说「不能读写文件」；
// ② 输出是给自己记账的 JSON，不是发给人的话。
```

[src/security/danger.ts:41–43](../src/security/danger.ts#L41)

```ts
// 只拦「往裸块设备写」。原来的 /\bdd\s+if=/ 认的是 dd 的**输入**，跟写盘无关，于是
// `dd if=/dev/zero of=/dev/null`（测速）、`dd if=/dev/sda of=/tmp/x.img`（只读备份）都被
// 拦了；而真正危险的逆序写法 `dd of=/dev/sda if=...` 反倒因为不匹配 dd\s+if= 漏掉了。
```

[src/security/danger.ts:58–60](../src/security/danger.ts#L58)

```ts
// Aurabot 自己的模块目录：变量赋值、管道删除、Move/Rename 都可能绕过
// 「Remove-Item 后面必须跟绝对路径」的通用规则。只要同一条命令里同时出现
// 受保护路径和删除/移动动作，就要求主人确认，宁可多问一次。
```

[src/security/leak-guard.ts:60–62](../src/security/leak-guard.ts#L60)

```ts
// 模型会把上一轮注入的群聊上下文 / 运行时环境整段当正文续写下来（长会话里出现过整块复读）。
// 块头命中即视为注入内容：toEndOfText 时取到结尾（注入方要把整段登记进指纹），
// 否则只取到本段结束（空行），避免把她写在块后面的正常回复一起删掉。
```

[src/security/leak-guard.ts:268–270](../src/security/leak-guard.ts#L268)

```ts
/** DSH 给模型的图片句柄：Image "名字" (sha256:...) ; request preview WxHpx.
 * 以及紧随其后的 Normalized copy 路径。模型复读时会把真实附件路径/哈希带出来。
 * 不要求行首（正文中间、前导空格都可能），但遇到 ||| 气泡分隔就停，别吞正常回复。 */
```

[src/chat/inbound/hooks/guard.ts:8–9](../src/chat/inbound/hooks/guard.ts#L8)

```ts
// 思考/草稿里的高频英文元话语。只认整句（以 . ! ? 结尾）里的这些词，
// 避免正文里偶尔出现的英文词被误判。
```

[src/chat/inbound/hooks/guard.ts:42–43](../src/chat/inbound/hooks/guard.ts#L42)

```ts
// 中文元话语：整句都是判断时直接当思考，不保留。
// 只在「很短的一条」上生效，避免误伤「这个跟我没关系吧」这种正常回答。
```

[src/chat/inbound/hooks/guard.ts:137–138](../src/chat/inbound/hooks/guard.ts#L137)

```ts
// 剩下的必须还有「成词」的东西才算有人话：中文 ≥1 字，或 ≥2 个连续字母数字。
// 都挖空之后什么都不剩 → 整条只有协议标记，按沉默处理。
```

[src/chat/inbound/hooks/guard.ts:173–174](../src/chat/inbound/hooks/guard.ts#L173)

```ts
// 干活时贴的代码块整段豁免：她发给主人的代码、命令行、日志不是「思考」。
// 只对围栏外面的部分切思考前缀，围栏里一个字都不动；长度上限也放宽。
```

[src/chat/inbound/hooks/guard.ts:191–192](../src/chat/inbound/hooks/guard.ts#L191)

```ts
// 整条只剩协议标记/属性串（cleanOutboundText 还不认识的新形态）：宁可沉默，也不发脏内容。
// 放在退化检测之前：残渣常常带一长串属性，LONG_TOKEN 会把它从退化检测里豁免掉。
```

[src/chat/policy/outbound/delivery.ts:36–37](../src/chat/policy/outbound/delivery.ts#L36)

```ts
// 投递器的约定：返回真值 = 已发出；返回 null/undefined/false = 没发出去。
// 抛错且是「结果不确定」类（超时/断线）由 finishDeliverError 处理。
```

[src/chat/policy/outbound/index.ts:532–533](../src/chat/policy/outbound/index.ts#L532)

```ts
// 宿主注入了投递器就直接发：模块只调 submit，不必自己管投递与状态流转
// （设计稿 §7 的「feed 语义」）。没注入时保持只记账，模块按 statusOf 自行跟进。
```

[src/chat/policy/proactive/purpose.ts:127–128](../src/chat/policy/proactive/purpose.ts#L127)

```ts
// reserveId → { at, to, itemId, sourceModule }
// 最近一次拒绝的 reason / detail（面板显示「为什么现在不发」，见 §8.1）
```

[src/chat/policy/rules/access.ts:58–59](../src/chat/policy/rules/access.ts#L58)

```ts
// group-full 不叫 full：插件自己的工具还要按 social 语义挂（模块里到处是 level === 'full' 判主人私聊），
// 真正的开关由 hub 按这一轮说话的人做（tools.restrict 收走核心工具）。
```

[src/chat/policy/rules/group.ts:49–50](../src/chat/policy/rules/group.ts#L49)

```ts
// 免打扰窗口：HH:mm 字符串，按分钟比（跨夜时 start > end）。与 inQuietHours 的小时粒度
// 不同——那边是「她别插话」，这里是「别人别叫醒她」，需要和面板上的时间控件对齐。
```

[src/chat/policy/rules/group.ts:102–103](../src/chat/policy/rules/group.ts#L102)

```ts
// 她刚说完，别人追一句「人呢」「不说话了」也算在问她。要她这几分钟确实说过话（burst > 0），
// 且这一条之前最近一条就是她——群里 A/B 正常聊天、B 回 A 一句「人呢」时别抢答
```

[src/chat/policy/rules/group.ts:108–109](../src/chat/policy/rules/group.ts#L108)

```ts
// 对外静默：落在窗口内时，非主人的消息一律不起轮次。要排在 must 分支之前，
// 否则被 @、被引用、叫了名字、被追问这四条会把窗口整个绕过去。
```

[src/chat/policy/rules/group.ts:134–135](../src/chat/policy/rules/group.ts#L134)

```ts
// 已经加入了这个话题：接着聊（每段看完再回，不受冷却和每小时上限限制）。她说话会续上这个状态，
// 她会看到自己接了几次、自己决定停不停，engagedMax 只是兜底
```

[src/chat/policy/rules/sticker.ts:16–17](../src/chat/policy/rules/sticker.ts#L16)

```ts
// 只看本段回复的文字/语音正文，不把表情名、图片地址和控制标签算成关键词。
// 实验性宽松匹配：宁可多放行；例如“地图”也会命中“图”，不是语义识别。
```

[src/chat/reply/format/code-fences.ts:3–4](../src/chat/reply/format/code-fences.ts#L3)

```ts
/** Fences can start directly inside a Satori envelope. Match marker runs atomically:
 * the closing run belongs to the code, the following </message> belongs to Satori. */
```

[src/chat/reply/format/code-fences.ts:16–17](../src/chat/reply/format/code-fences.ts#L16)

```ts
// In compact, unclosed examples the first </message> terminates the bubble.
// A closing fence immediately following a literal tag still belongs to the code.
```

[src/chat/reply/format/parse.ts:125–126](../src/chat/reply/format/parse.ts#L125)

```ts
/** Parse public model output once into framework elements. Only bot actions that
 * need conversation state (speech synthesis, sticker lookup, quotes) become commands. */
```

[src/chat/reply/format/sanitize.ts:1–2](../src/chat/reply/format/sanitize.ts#L1)

```ts
// 清洗：Markdown、协议残片、工具调用文本、思考前缀、提示词复读，全在这里剥掉。
// 出站清洗与截断也在这一层，因为它和区间表共用同一套坐标。
```

[src/chat/reply/format/sanitize.ts:94–95](../src/chat/reply/format/sanitize.ts#L94)

```ts
// 拍了一张新的 / 拍了张新照片 / 刚拍了一张 / 拍照了 / 拍了张照片给你 / 照了张照片
// 注意：裸「拍好了」「拍到了」「拍完了」「照了」没有量词/媒体名词，按正常叙述保留。
```

[src/chat/reply/format/sanitize.ts:115–116](../src/chat/reply/format/sanitize.ts#L115)

```ts
// 圆括号/中文方括号与 ASCII 方括号分开配对：不能把「（图片发出]」这种混括号当动作，
// 也不能漏掉模型常写的 [图片发出] / [照片发你了]；[图片] 仍是占位，不在动作词表里所以保留。
```

[src/chat/reply/format/sanitize.ts:456–457](../src/chat/reply/format/sanitize.ts#L456)

```ts
// 出站统一兜底：正文标记本身不能发出去。turn/end 已经解析过标记，
// 但空间说说、B 站评论、命令回复这些不走 turn/end 的出口也要剥一次（没有标记时原样返回）。
```

[src/chat/reply/format/tool-ranges.ts:1–2](../src/chat/reply/format/tool-ranges.ts#L1)

```ts
// 清洗：Markdown、协议残片、工具调用文本、思考前缀、提示词复读，全在这里剥掉。
// 出站清洗与截断也在这一层，因为它和区间表共用同一套坐标。
```

[src/chat/reply/format/tool-ranges.ts:181–182](../src/chat/reply/format/tool-ranges.ts#L181)

```ts
// { start, end, kind, paired }
// 1) 协议标签：成对的连同中间参数一起删，孤立的只删标记；未闭合的内部推理整段吞掉
```

[src/chat/reply/format/tool-ranges.ts:240–241](../src/chat/reply/format/tool-ranges.ts#L240)

```ts
// 4) 通用下划线标签：只认 tool/param/invoke 类名（<x_1>、<snake_case> 这类正常文字不删）
// 只认协议类名和本插件已知的工具名前缀，避免 <x_1>、<snake_case> 这类正常文字被误删。
```

[src/core/bot/index.ts:1–2](../src/core/bot/index.ts#L1)

```ts
// Bot：一个已上线的机器人实例。
// 契约本身在 src/types/adapter/bot.ts；这里只留运行时行为（状态校验、目标构造）。
```

[src/core/bot/instance/bot.ts:74–75](../src/core/bot/instance/bot.ts#L74)

```ts
// 资源 API（getUser / getChannel / getMessage……）不逐个转发：
// 代理把一切未覆盖的成员绑回原实例，适配器以后新增接口不会在这里漏掉。
```

[src/core/bot/instance/registry.ts:1–2](../src/core/bot/instance/registry.ts#L1)

```ts
// Bot 注册表：宿主与各插件视图共享同一列表。
// bots 同时支持三种取法：ctx.bots[0]、ctx.bots.get('id')、ctx.bots.list()。
```

[src/core/config/panel.ts:20–21](../src/core/config/panel.ts#L20)

```ts
// 面板要能显示/修改「单个聊天的思考档位」（chatEfforts），所以回传这份配置；
// 它本来就不含敏感内容，只是「聊天 → 模型 → 档位」的映射。
```

[src/core/config/panel.ts:42–43](../src/core/config/panel.ts#L42)

```ts
// 面板局部保存不带 vector 时用上一份 mode 补回，否则 baseUrl 会把用户选中的 local
// 在 normalize 里重新推成 remote。
```

[src/core/config/panel.ts:50–51](../src/core/config/panel.ts#L50)

```ts
// 面板明确带了非空 chatEfforts（面板上改过单个聊天的档位）就以面板为准；
// 没带或带的是空对象（旧版面板 / 面板没动过）时保留当前值——QQ 里 /effort 设过的不被清掉。
```

[src/core/config/panel.ts:81–82](../src/core/config/panel.ts#L81)

```ts
// 主人的抖音 secUid / uid / 昵称只能由「核对」写入，面板存配置时保留原值
// 联动密钥只由插件生成，面板不能改
```

[src/core/config/shape/defaults.ts:1–2](../src/core/config/shape/defaults.ts#L1)

```ts
// 配置的唯一形状来源：默认值 + 由它派生的类型。
// 这里只放数据与类型，不放读写与归一化（那些在 ./index.ts）。
```

[src/core/config/shape/defaults.ts:40–41](../src/core/config/shape/defaults.ts#L40)

```ts
/** 自定义渠道费率：{ 渠道: { 完整模型名: 费率 } }。 */
/** 按工作区单独覆盖的上报开关。 */
```

[src/core/config/shape/defaults.ts:70–71](../src/core/config/shape/defaults.ts#L70)

```ts
// 危险命令确认（默认开）：她在私聊里执行删根目录/格式化/关机/下载后直接执行等
// 终端命令前，先私聊问主人，回复「确认」才执行；超时或「取消」就拦下。
```

[src/core/config/shape/defaults.ts:73–74](../src/core/config/shape/defaults.ts#L73)

```ts
// 浏览器（全局）：useDshSidebar = 需要浏览器的模块（逛网页 / 刷抖音 / 小红书 / 小黑盒验证）
// 连 DSH 侧边浏览器的共享实例（ego，画面在 DSH 右侧实时可见），不为每个模块各开一个独立窗口。
```

[src/core/config/shape/defaults.ts:100–101](../src/core/config/shape/defaults.ts#L100)

```ts
// 面板「她的画作」显示最近几张（1~50；只影响显示，不删文件）
// 自定义接法：url 里可以用 {prompt} {model} {size} {width} {height} {image}（参考图 base64）；params 是参数名/值（值里也能用这些占位符）
```

[src/core/config/shape/defaults.ts:105–106](../src/core/config/shape/defaults.ts#L105)

```ts
// MiniMax H3 Image：/v1/images/generations（文生图）、/v1/images/edits（1~16 张参考图改画）；
// apiKey 留空 = 复用 voice.minimax.apiKey（同一个开放平台 Key）。n 一次生成几张，area 是 1K/2K/4K。
```

[src/core/config/shape/defaults.ts:114–115](../src/core/config/shape/defaults.ts#L114)

```ts
// 生成后抽 4 帧交给视觉模型，写进她的上下文
// MiniMax H3：/v2/video_generation 创建任务 → /v2/query/video_generation/{id} 轮询 → 下载
```

[src/core/config/shape/defaults.ts:121–122](../src/core/config/shape/defaults.ts#L121)

```ts
// 留空跟随聊天模型
// 主人私聊里问起群里的事：把最近 24 小时的群聊流水补进这一轮（默认关，开启前先把群加进白名单）
```

[src/core/config/shape/defaults.ts:136–137](../src/core/config/shape/defaults.ts#L136)

```ts
// 豆包语音（火山引擎）预设：地址、请求头、请求体全内置，只留 API Key + 音色给人填
// resourceId 留空 = 按音色自动配（1.0 音色配 seed-tts-1.0，2.0 音色配 seed-tts-2.0）
```

[src/core/config/shape/defaults.ts:139–140](../src/core/config/shape/defaults.ts#L139)

```ts
// Breeze 语音：cloud 走 BreezeBlue（`POST {url}/v1/text-to-speech/{音色id}` + xi-api-key），
// local 走本机自建 breeze_infer（`POST {url}/v1/audio/speech` 的 multipart 表单）；语气写在 instructions 里（中文）。
```

[src/core/config/shape/defaults.ts:159–160](../src/core/config/shape/defaults.ts#L159)

```ts
// MiniMax 语音：开放平台「接口密钥」+ 音色库里的 Voice ID（也能填声音设计 / 复刻的自定义 id）；
// emotion 留 auto 就不传，交给模型按文字自己匹配
```

[src/core/config/shape/defaults.ts:171–172](../src/core/config/shape/defaults.ts#L171)

```ts
// 语音条里的表情/emoji 不念出来，单独补一条文字发出去
// 语音条变声：用翻唱里导入的 RVC 音色模型（先 TTS 念，再变声）。留空 = 不变声
```

[src/core/config/shape/defaults.ts:194–195](../src/core/config/shape/defaults.ts#L194)

```ts
// 用视觉模型起备注
// 起名单独挑的模型：{ provider, model }；留空 = 跟随聊天用的模型
```

[src/core/config/shape/defaults.ts:276–277](../src/core/config/shape/defaults.ts#L276)

```ts
// 真正交给模型的记忆条数：直接命中几条 + 联想几条（各自独立上限，最后合起来进上下文）。
// recallCount 是「直接命中」的上限；recallTotal 是总数护栏（0 = 不额外限制）。
```

[src/core/config/shape/defaults.ts:279–280](../src/core/config/shape/defaults.ts#L279)

```ts
// 行为驱动的档位升档：被想起的天数 + 时间把 importance 慢慢涨上去，够门槛就升档。
// assocPerHitDay：几次联想折算成「想起来一天」（联想也算加深，但比直接命中轻）。
```

[src/core/config/shape/defaults.ts:282–283](../src/core/config/shape/defaults.ts#L282)

```ts
// 遗忘曲线的时间基数（天）。默认 20：普通记忆约 60 天才淡忘，长期用不容易「刚说过就忘」。
// 调到 8 左右更像人类（1 天后剩 75%、1 个月后剩 5%），但记住的东西会明显变少。
```

[src/core/config/shape/defaults.ts:311–312](../src/core/config/shape/defaults.ts#L311)

```ts
// gitee | webdav
// WebDAV：填服务器地址（自动建 aurabot-backups），密码按密钥处理
```

[src/core/config/shape/defaults.ts:331–332](../src/core/config/shape/defaults.ts#L331)

```ts
// 自己写的模块的设置：{ 模块id: {...} }
// 联动：让别的程序、DSH 里别的会话和插件也能用她
```

[src/core/config/state/files.ts:148–149](../src/core/config/state/files.ts#L148)

```ts
// Older versions could record an invalid package before validating it.
// Validation precedes all writes. Keep the rejected request for inspection.
```

[src/core/config/state/files.ts:203–204](../src/core/config/state/files.ts#L203)

```ts
// A renamed package keeps its UUID. The journal writes the new package directory
// before removing the old files, so interruption and replay are safe.
```

[src/core/config/state/normalize.ts:42–43](../src/core/config/state/normalize.ts#L42)

```ts
// 请求头：正常是字符串（一行一个）；手写成对象 / 数组时展开成同样的多行文本，
// 免得下游按行解析时认不出来，静默把头全丢掉。
```

[src/core/config/state/normalize.ts:57–58](../src/core/config/state/normalize.ts#L57)

```ts
// 上报开关：总开关 + 按工作区的覆盖。工作区路径原样当键（调用方会先规范化），
// 覆盖项只认布尔值，别的（0、''、null）一律当「没写」，跟随总开关。
```

[src/core/config/state/normalize.ts:221–222](../src/core/config/state/normalize.ts#L221)

```ts
// 豆包预设：Key 去两端空白并限长（粘整段文件时不会把整个配置撑爆），音色 id 也限长；
// resourceId 只认这两个合法值，填别的当没填（留空时按音色自己认）
```

[src/core/config/state/normalize.ts:307–308](../src/core/config/state/normalize.ts#L307)

```ts
// 心情项：坏项/重复键丢弃、一条不剩回落到出厂十项；老的存档里没有这个键时也是十项
// （normalize 只补缺省，不会把用户删到只剩两项的配置洗回十项）。
```

[src/core/config/state/normalize.ts:410–411](../src/core/config/state/normalize.ts#L410)

```ts
// 区分「用户明确选了 local/remote」和「没写 mode、按 baseUrl 推出来的默认」。
// 前者在 partial 保存时必须保留；后者要让老客户端只传 baseUrl 仍能切到 remote。
```

[src/core/config/state/normalize.ts:492–493](../src/core/config/state/normalize.ts#L492)

```ts
// 手工改配置文件 / 从旧版复制过来时，常见前后空格和换行：不归一化会让「看起来填了」的地址或
// 模型名实际带空白，请求失败又很难查。Key 也去掉换行与首尾空格（不改变可见字符）。
```

[src/core/config/state/normalize.ts:531–532](../src/core/config/state/normalize.ts#L531)

```ts
// 「服务地址」下拉的用户自添地址：{ name, url }；只要 http(s) 链接，按地址去重，最多 20 条
// （官方推荐的赞助商地址固定第一项，不存这里；旧版只存字符串的自动用域名当名字）
```

[src/core/config/state/normalize.ts:541–542](../src/core/config/state/normalize.ts#L541)

```ts
// 只校验格式，不再按固定白名单改写：预设之外的合法模型名要原样保留，
// 服务端到底支不支持由实际请求结果说话（静默换成别的模型比报错更难查）。
```

[src/core/config/state/persist.ts:24–25](../src/core/config/state/persist.ts#L24)

```ts
// vector.mode 是 normalize 里的不可枚举派生值；JSON.stringify 会丢掉它，
// 面板切「本地/在线」就永远写不进 config.json。落盘前复制一份并把它变成可枚举字段。
```

[src/core/config/state/persist.ts:28–29](../src/core/config/state/persist.ts#L28)

```ts
// 只持久化用户显式选择过的 mode；默认 local 是从空 baseUrl 推出来的派生值，写盘后会
// 在下次 load 被误当成 modeExplicit=true，导致旧客户端只传 baseUrl 永远切不到在线。
```

[src/core/config/state/persist.ts:35–36](../src/core/config/state/persist.ts#L35)

```ts
// 非枚举的 vector.mode 经 spread/structuredClone 会丢；调用方没显式带 mode 时，
// 沿用上一份权威配置的 mode，避免一次无关保存把「本地」又推回 baseUrl 推断的 remote。
```

[src/core/llm/index.ts:68–69](../src/core/llm/index.ts#L68)

```ts
// 部分 OpenAI 兼容模型不接受 temperature（例如推理模型直接报 Unsupported parameter）。
// 只记录「明确被拒过」的模型；没被拒过的模型仍照常带默认温度，不改变原行为。
```

[src/core/llm/index.ts:126–127](../src/core/llm/index.ts#L126)

```ts
// 宿主根本没有查询接口时（老版本 DSH）维持老行为：照传，由下方的「被拒就重试」兜底。
// 有接口且查到「不支持」，才真的不传。
```

[src/core/llm/usage/usage.ts:209–210](../src/core/llm/usage/usage.ts#L209)

```ts
// Mirrors DSH's tokenUsage fold: last settlement wins within a turn/step; retry starts a new charge.
// Stored cursors make a repeated event / a resumed session idempotent without retaining chat content.
```

[src/core/message/media/img.ts:76–77](../src/core/message/media/img.ts#L76)

```ts
// 占位，别让管道堵住
// ffmpeg 可能在输入写完前退出（坏图、路径不对等）；stdin 的异步错误不能让宿主进程崩溃。
```

[src/core/module/governance.ts:6–7](../src/core/module/governance.ts#L6)

```ts
// 日志兜底：出站治理的日志是「锦上添花」，绝不能因为它把发送链路炸了。
// 全等级 NOOP + safeLog：log 缺失 / 某个等级不是函数 / 日志器自己抛错，都只当没记上。
```

[src/core/module/governance.ts:107–108](../src/core/module/governance.ts#L107)

```ts
// 代发是异步的（引擎决断要走一轮模型），返回 Promise：
// 发出去了 → { message_id }，引擎决断不发 / 投递失败 → null（旧调用口语义不变）
```

[src/core/module/governance.ts:172–173](../src/core/module/governance.ts#L172)

```ts
// 只代发「主动私聊主人」；群聊、朋友私聊均按原路径。
// 治理范围由服务自己判（它的 getConfig 里有 ownerQQ），模块层不必依赖 core.getConfig。
```

[src/core/module/governance.ts:187–188](../src/core/module/governance.ts#L187)

```ts
// 门闸已经放行并预占了额度，但代发路径不用这份预占（宿主内部走 review 预占）——
// 立刻释放，保证「代发不占引擎说话额度」。
```

[src/core/module/governance.ts:320–321](../src/core/module/governance.ts#L320)

```ts
// 出站治理服务不下发给模块：模块能拿到原始 svc 就能自己填 moduleId 冒充别人，
// 也会绕过 api.proactive 的身份绑定。模块只能走 api.proactive（见 makeApi）。
```

[src/core/module/kernel/api.ts:123–124](../src/core/module/kernel/api.ts#L123)

```ts
// 内置模块和替换它的版本用原来的路径（内置的面板页照常能用）；新模块放在 /ext/模块id/ 下
// 额外实例再往下一层：/ext/<id>/i/<实例名>，主实例的路径保持不变。
```

[src/core/module/kernel/api.ts:296–297](../src/core/module/kernel/api.ts#L296)

```ts
// 用取值器而不是一次性求值：宿主可能晚于模块加载才注入 core.outbound，
// 写成普通属性会导致 available 永远为 false（而 submit 实际可用）。
```

[src/core/module/kernel/create.ts:89–90](../src/core/module/kernel/create.ts#L89)

```ts
// id → 停止次数，取消在途 import
// 模块每次（重）启动都递增一次「代际」：hub 用它判断会话里挂的工具是不是旧模块实例的闭包。
```

[src/core/module/kernel/create.ts:92–93](../src/core/module/kernel/create.ts#L92)

```ts
// 导航版本：模块安装/启停/失败/重载（含可用平台随定义变化）时递增；
// 面板首屏轮询 /panel/pulse 拿它判断要不要重新拉导航摘要（方案 §二/§2.1）。
```

[src/core/module/kernel/create.ts:96–97](../src/core/module/kernel/create.ts#L96)

```ts
// id → { dir, file, stamp }
/** 额外实例上一次启动时的配置快照：配置一改就重启那个实例（适配器要重连）。 */
```

[src/core/module/kernel/create.ts:148–149](../src/core/module/kernel/create.ts#L148)

```ts
// 接口挂在哪：内置模块（以及从内置搬到社区库的那几个）沿用原来的根路径，别的模块挂在自己的 /ext/<id>/ 下。
// 面板里的 call('/x') 要用同一份判断决定基址（见 status().routesAtRoot），两边不能各算各的。
```

[src/core/module/kernel/create.ts:291–292](../src/core/module/kernel/create.ts#L291)

```ts
// 设置的默认值补进配置（面板表单直接有值可改；已经填过的不动）。
// 只有主实例落盘：额外实例的默认值由 api.settings() 在读取时合并，不往共享配置里写。
```

[src/core/module/kernel/create.ts:692–693](../src/core/module/kernel/create.ts#L692)

```ts
// 有实例的模块：改配置（改实例、加实例、删实例、改主配置里的 token）必须让实例重连，
// 否则面板上明明改了、实际还在用旧参数跑。
```

[src/core/module/loader.ts:169–170](../src/core/module/loader.ts#L169)

```ts
// 单文件插件：直接躺在 modules/ 下的 .mjs。
// 不认 .js —— 用户目录里没有 package.json 兜 type，.js 会被 Node 当成 CommonJS，import 必炸。
```

[src/core/module/manifest.ts:1–2](../src/core/module/manifest.ts#L1)

```ts
// 模块清单：只读 package.json 的 `aurabot` 段。
// 面板、市场、加载器都走这一个函数，避免三处各读各的。
```

[src/core/module/manifest.ts:46–47](../src/core/module/manifest.ts#L46)

```ts
// 顺序即优先级：发行为主的 mjs / js 在前，TS 放最后 ——
// 只有「本地在写源码、还没构建」时才会落到 index.ts（加载时转成 JS 再跑）。
```

[src/core/net/http-compress.ts:1–2](../src/core/net/http-compress.ts#L1)

```ts
// 面板 JSON 响应压缩：只有 application/json、> 2 KB、客户端接受 gzip 时才压。
// 返回 { payload, encoding }，编码为空表示原样发送。
```

[src/core/net/index.ts:44–45](../src/core/net/index.ts#L44)

```ts
// 6to4 中继
// 198.18.0.0/15 是基准测试段，但 Clash/fake-ip 也用它；不能当内网拦，否则代理用户图片全挂
```

[src/core/net/index.ts:112–113](../src/core/net/index.ts#L112)

```ts
// URL 解析器会把 [::ffff:192.168.1.1] 正规化成 [::ffff:c0a8:101]；
// 这里再兼容 DNS 直接返回带点分 IPv4 的形态，先转成十六进制分组。
```

[src/core/net/index.ts:125–126](../src/core/net/index.ts#L125)

```ts
// ---------- SSRF 防护强度 ----------
// 默认严格；setSsrpMode 保留给宿主/测试注入，未接面板时始终 strict。
```

[src/core/pipeline/index.ts:296–297](../src/core/pipeline/index.ts#L296)

```ts
// 炸之前已经往会话里发过东西，说明这条它已经认领了。
// 这时候再交给模型，用户就会收到两条——所以按「处理完了」收口。
```

[src/core/pipeline/target.ts:1–2](../src/core/pipeline/target.ts#L1)

```ts
// 发送目标：所有出站消息最终都指向一个 Target。
// 结构声明在 src/types/core/target.ts；这里是构造与比对的小工具。
```

[src/core/runtime/workspace-move.ts:1–2](../src/core/runtime/workspace-move.ts#L1)

```ts
// 工作区搬家：DSH 把会话路径写在日志头、工作区表和缓存里，没有改路径的接口，运行中也不能动这些文件。
// 所以文件搬到新位置，原路径留一个目录联接：DSH 和已有会话照常用原路径，东西实际在新位置。
```

[src/core/service/observe.ts:29–30](../src/core/service/observe.ts#L29)

```ts
// Preserve synchronous results and lazy query builders. Unknown sync getter results
// cannot prove remote availability; rejected requests and async results can.
```

[src/core/store/import-version.ts:10–11](../src/core/store/import-version.ts#L10)

```ts
// Only the organized v2 layout identifies an older v2 installation. A v1 tree
// may coexist here. Never move its files or publish a partially copied tree.
```

[src/core/store/import-version.ts:36–37](../src/core/store/import-version.ts#L36)

```ts
// pluginHome() recreates these generated links against the new version root.
// Keep real files in the home and never traverse a link into the old installation.
```

[src/core/store/messages.ts:47–48](../src/core/store/messages.ts#L47)

```ts
// The legacy chat facade exposes synchronous day snapshots to recall and consolidation.
// Publish a new snapshot only after its database operation commits.
```

[src/core/store/sqlite-lock.ts:3–4](../src/core/store/sqlite-lock.ts#L3)

```ts
// Configuration recovery runs before plugins load. Keep the same process lock
// across upgrades, even when a different application database driver is selected.
```

[src/persona/emotions.ts:167–168](../src/persona/emotions.ts#L167)

```ts
// 最长只认 72 小时：隔了很久才跑一次时，别把「三天前的兴奋」按精确公式留一点点，
// 直接当成已经淡完了（与旧 deriveMoods 的上限一致）。
```

[src/security/leak-guard.ts:24–25](../src/security/leak-guard.ts#L24)

```ts
// 显示层归一化：空白、标点/符号、零宽字符、Markdown ** / 反引号 / ||| 都去掉后再比对，
// 这样插换行、拆气泡、加粗、每字插空格、零宽字符都绕不过复读检测；同时保留坐标映射，删除时仍删原文。
```

[src/security/leak-guard.ts:84–85](../src/security/leak-guard.ts#L84)

```ts
// memsearch 插件每轮还会在上下文最前面挂一行可用性提示（[memsearch] Recall available …）。
// 它不是提示词复读、也不在 fingerprint 来源里，模型复述时会原样当正文发出去（2026-11-23 私聊）。
```

[src/security/leak-guard.ts:324–325](../src/security/leak-guard.ts#L324)

```ts
// 连续窗口先合并，再把复读段落两端格式字符（空格/标点/反引号等）一起带走，避免残留「。」或反引号；
// 但不动 ||| / ｜，气泡分隔符要保留下游拆条逻辑。
```

[src/tools/index.ts:1–2](../src/tools/index.ts#L1)

```ts
// 工具的写法。具体的工具都在各个模块里（packages/*），按会话注册（agent.ctx.tools.register），只出现在 Aurabot 的会话里。
// 工具定义一旦确定尽量别改：改一次，DeepSeek 的前缀缓存就失效一次。
```

[src/tools/index.ts:69–70](../src/tools/index.ts#L69)

```ts
// 慢工具（生图、翻唱……）：卡住超过 1.5 秒就先往 QQ 发一条「正在做」的提示，
// 不让主人干等一整轮；具体提示语就写在这里。快工具不用标。
```

[src/types/adapter/bot.ts:111–112](../src/types/adapter/bot.ts#L111)

```ts
/** Native actions explicitly supported by the current adapter connection. */
/** Adapter-specific element names accepted from model replies. */
```

[src/types/adapter/bot.ts:143–144](../src/types/adapter/bot.ts#L143)

```ts
/** 平台原生调用：QQ 是 OneBot action，Telegram 是 Bot API 方法名。没有原生口的平台抛 UnsupportedApiError。 */
/** OneBot 适配器提供的原生协议请求。 */
```

[src/types/plugin/ctx.ts:352–353](../src/types/plugin/ctx.ts#L352)

```ts
/** 实例工作目录，data 子目录与 dataDir() 相同。 */
/** 注册控制台配色。ID 以 ext- 开头，插件停用时自动移除。 */
```

[src/types/plugin/ctx.ts:385–386](../src/types/plugin/ctx.ts#L385)

```ts
/** 注册给 AI 调用的工具：用户不能直接触发，得模型自己决定调用并传参。 */
/** 动态工厂可声明所有可能返回的工具名，启用时即保留。 */
```

## 单行注释

[src/chat/inbound/filter/member-filter.ts:2](../src/chat/inbound/filter/member-filter.ts#L2)

```ts
// 群消息入口过滤；纯配置判断，不联网、不创建计时器。
```

[src/chat/inbound/filter/member-filter.ts:4](../src/chat/inbound/filter/member-filter.ts#L4)

```ts
/** 一条「不回应」规则：在哪些群里不理这个人。 */
```

[src/chat/inbound/filter/member-filter.ts:11](../src/chat/inbound/filter/member-filter.ts#L11)

```ts
/** memberFilter 配置段的归一化结果。 */
```

[src/chat/inbound/filter/member-filter.ts:17](../src/chat/inbound/filter/member-filter.ts#L17)

```ts
/** 归一化时的宽松入参：配置文件里可能是任意形状。 */
```

[src/chat/inbound/filter/member-filter.ts:24](../src/chat/inbound/filter/member-filter.ts#L24)

```ts
// 无效文件配置不会变成「所有群」；面板另行严格拒绝无效输入。
```

[src/chat/inbound/hooks/guard.ts:1](../src/chat/inbound/hooks/guard.ts#L1)

```ts
// 发送前剥离模型的思考前缀，拦截重复文本和草稿标记。
```

[src/chat/inbound/hooks/guard.ts:3](../src/chat/inbound/hooks/guard.ts#L3)

```ts
/** 插件约定的「这轮不说话」标记，和 reply.js 的 SILENCE 是同一个字符串。 */
```

[src/chat/inbound/hooks/guard.ts:12](../src/chat/inbound/hooks/guard.ts#L12)

```ts
// 中文元话语（模型用中文写思考时）：只认句首或标点后，且要求句子很短，避免误伤正常说话。
```

[src/chat/inbound/hooks/guard.ts:15](../src/chat/inbound/hooks/guard.ts#L15)

```ts
// 草稿标记：出现在正文里就不是给人看的话。
```

[src/chat/inbound/hooks/guard.ts:18](../src/chat/inbound/hooks/guard.ts#L18)

```ts
// 英文句子：以字母开头、不含中文、以 . ! ? 结尾；长度限一下，避免贪婪跨越正文。
```

[src/chat/inbound/hooks/guard.ts:22](../src/chat/inbound/hooks/guard.ts#L22)

```ts
// 带代码围栏的消息放宽到 20k：干活时贴代码、命令行、日志是正常输出，不能按「超长思考」拦。
```

[src/chat/inbound/hooks/guard.ts:25](../src/chat/inbound/hooks/guard.ts#L25)

```ts
// base64 / 哈希 / 长 ID：连续 40 个以上字母数字，不按「复读」判断。
```

[src/chat/inbound/hooks/guard.ts:50](../src/chat/inbound/hooks/guard.ts#L50)

```ts
// 剩下的不是中文（整条都是英文思考），或只剩沉默标记，就当这轮没话。
```

[src/chat/inbound/hooks/guard.ts:78](../src/chat/inbound/hooks/guard.ts#L78)

```ts
/** 只有沉默标记 / 纯标点时算「没有内容」。 */
```

[src/chat/inbound/hooks/guard.ts:94](../src/chat/inbound/hooks/guard.ts#L94)

```ts
/** 已知协议标签：acp / state / poke 闭合 / DSML 系列 / tool 调用类。 */
```

[src/chat/inbound/hooks/guard.ts:102](../src/chat/inbound/hooks/guard.ts#L102)

```ts
/** 属性串形状：`tokens="86" type="text" time="…"`（可能带前导 `=`）。 */
```

[src/chat/inbound/hooks/guard.ts:104](../src/chat/inbound/hooks/guard.ts#L104)

```ts
/** 消息编号：`m01990`。 */
```

[src/chat/inbound/hooks/guard.ts:127](../src/chat/inbound/hooks/guard.ts#L127)

```ts
// 只有插件自己的合法标记（发个戳一戳 / 发个语音 / 发个表情）：那是内容，不是残渣。
```

[src/chat/inbound/hooks/guard.ts:129](../src/chat/inbound/hooks/guard.ts#L129)

```ts
// 先把已知标记挖空；挖完什么都不剩 → 残渣。
```

[src/chat/inbound/hooks/guard.ts:131](../src/chat/inbound/hooks/guard.ts#L131)

```ts
// 围栏内是正当内容，不参与判定
```

[src/chat/inbound/hooks/guard.ts:133](../src/chat/inbound/hooks/guard.ts#L133)

```ts
// 兜住将来出现的不认识的新协议帧（含不带属性的闭标签）
```

[src/chat/inbound/hooks/guard.ts:162](../src/chat/inbound/hooks/guard.ts#L162)

```ts
// eslint-disable-line no-unused-vars
```

[src/chat/inbound/hooks/guard.ts:166](../src/chat/inbound/hooks/guard.ts#L166)

```ts
// 已由投递入口取出完整消息块。图片不需要文字，块内也允许讨论思考过程。
```

[src/chat/inbound/hooks/guard.ts:194](../src/chat/inbound/hooks/guard.ts#L194)

```ts
// base64 / 哈希 / 长 ID 这类长串不按「复读」处理，否则贴一串数据就被当成退化了。
```

[src/chat/memory-text.ts:1](../src/chat/memory-text.ts#L1)

```ts
/** 普通主动搭话与目的引擎共用的问法；事实和问题只是素材。 */
```

[src/chat/memory-text.ts:6](../src/chat/memory-text.ts#L6)

```ts
/** 私聊里明确要求记住或忘掉，其他说法照常聊天。 */
```

[src/chat/memory-text.ts:11](../src/chat/memory-text.ts#L11)

```ts
// 「记住了吗」「忘掉吧」「别记这个」是聊天不是吩咐，也说不清要记什么、忘什么
```

[src/chat/memory-text.ts:13](../src/chat/memory-text.ts#L13)

```ts
// 密码这类东西不该长期存着
```

[src/chat/memory-text.ts:21](../src/chat/memory-text.ts#L21)

```ts
/** 切词：英文/数字整词；中文连续段拆成二元字组（单字段保留单字，去掉停用字）。 */
```

[src/chat/policy/mutes.ts:12](../src/chat/policy/mutes.ts#L12)

```ts
/** 每个聊天的闭嘴状态：房间键 → 截止毫秒，0 表示一直。 */
```

[src/chat/policy/outbound/constants.ts:1](../src/chat/policy/outbound/constants.ts#L1)

```ts
// 出站治理的契约常量（设计稿 §3「账本」/ §4「档位与因果」）。
```

[src/chat/policy/outbound/delivery.ts:28](../src/chat/policy/outbound/delivery.ts#L28)

```ts
// 异步结果：投递器返回 Promise 时等它；返回普通值也照常处理
```

[src/chat/policy/outbound/delivery.ts:34](../src/chat/policy/outbound/delivery.ts#L34)

```ts
/** 投递成功/明确失败的收尾。 */
```

[src/chat/policy/outbound/delivery.ts:49](../src/chat/policy/outbound/delivery.ts#L49)

```ts
/** 投递抛错的收尾：区分「明确失败」与「结果未明」，未明的不重试也不退款。 */
```

[src/chat/policy/outbound/delivery.ts:73](../src/chat/policy/outbound/delivery.ts#L73)

```ts
/** submit 内部用：发一条刚落账的条目并返回结果。 */
```

[src/chat/policy/outbound/helpers.ts:2](../src/chat/policy/outbound/helpers.ts#L2)

```ts
// 出站治理的纯函数与类型：不碰状态，只做收敛与判定。
```

[src/chat/policy/outbound/helpers.ts:38](../src/chat/policy/outbound/helpers.ts#L38)

```ts
/** 从任意配置形状里取全局配置；外面传对象、函数、都没给都兜得住。 */
```

[src/chat/policy/outbound/helpers.ts:48](../src/chat/policy/outbound/helpers.ts#L48)

```ts
/** 读档位：只认 config.outboundPolicy.tier（兼容旧变量名 config.ext.outboundPolicy.tier），其余一律回落 pass。 */
```

[src/chat/policy/outbound/helpers.ts:70](../src/chat/policy/outbound/helpers.ts#L70)

```ts
/** 幂等键：moduleId|itemId|to|channel（契约 L97）。 */
```

[src/chat/policy/outbound/helpers.ts:75](../src/chat/policy/outbound/helpers.ts#L75)

```ts
/** 文本字节数（按 UTF-8 计，8KB 上限用）。 */
```

[src/chat/policy/outbound/helpers.ts:82](../src/chat/policy/outbound/helpers.ts#L82)

```ts
/** 生成一个稳定前缀的 id（不需要加密强度，够本地唯一即可）。 */
```

[src/chat/policy/outbound/helpers.ts:89](../src/chat/policy/outbound/helpers.ts#L89)

```ts
/** 因果分类：无 cause / unknown 一律按 background 保守处理（契约 L87）。 */
```

[src/chat/policy/outbound/index.ts:13](../src/chat/policy/outbound/index.ts#L13)

```ts
/** 出站治理的调用选项。 */
```

[src/chat/policy/outbound/index.ts:51](../src/chat/policy/outbound/index.ts#L51)

```ts
// ── 主工厂 ─────────────────────────────────────────────────────────────────
```

[src/chat/policy/outbound/index.ts:74](../src/chat/policy/outbound/index.ts#L74)

```ts
// 宿主投递器：由 hub 侧注入（一般是 (to, text) => hub.sendText(...)，带 outboundDone 免重复判定）
```

[src/chat/policy/outbound/index.ts:77](../src/chat/policy/outbound/index.ts#L77)

```ts
// hooks.fsSync === false 时彻底不碰磁盘（测试用）；默认同步落盘
```

[src/chat/policy/outbound/index.ts:80](../src/chat/policy/outbound/index.ts#L80)

```ts
/** 策略源登记表：name -> policy（幂等，同 name 覆盖） */
```

[src/chat/policy/outbound/index.ts:82](../src/chat/policy/outbound/index.ts#L82)

```ts
/** 活跃策略源选择：'purpose' | 'auto'（auto=取 ready 的那个） */
```

[src/chat/policy/outbound/index.ts:85](../src/chat/policy/outbound/index.ts#L85)

```ts
/** reserveId -> { policyName, key, deliveryId } —— 等待 commit/release 的预占 */
```

[src/chat/policy/outbound/index.ts:87](../src/chat/policy/outbound/index.ts#L87)

```ts
/** 已结算的 reserveId -> { outcome, at }（重复调用返回 settled，不抛错） */
```

[src/chat/policy/outbound/index.ts:89](../src/chat/policy/outbound/index.ts#L89)

```ts
/** 统计（status() 里给面板看） */
```

[src/chat/policy/outbound/index.ts:95](../src/chat/policy/outbound/index.ts#L95)

```ts
// 未纳管（managed:false）的放行次数
```

[src/chat/policy/outbound/index.ts:101](../src/chat/policy/outbound/index.ts#L101)

```ts
/** 上一次观察到的 owner（用于惰性比对，变了就作废旧 pending） */
```

[src/chat/policy/outbound/index.ts:108](../src/chat/policy/outbound/index.ts#L108)

```ts
// ── 策略源 ──────────────────────────────────────────────────────────────
```

[src/chat/policy/outbound/index.ts:110](../src/chat/policy/outbound/index.ts#L110)

```ts
/** 安全调 state()：策略源抛错时按 'error' 处理（故障语义要求 deny，不能静默 pass）。 */
```

[src/chat/policy/outbound/index.ts:140](../src/chat/policy/outbound/index.ts#L140)

```ts
// auto：只有 purpose；不可用则降级（交给上层按故障语义处理）
```

[src/chat/policy/outbound/index.ts:145](../src/chat/policy/outbound/index.ts#L145)

```ts
// 没有 ready 的：如果有已配置策略源，就报它（非 ready → deny）
```

[src/chat/policy/outbound/index.ts:165](../src/chat/policy/outbound/index.ts#L165)

```ts
// 幂等：同 name 覆盖
```

[src/chat/policy/outbound/index.ts:178](../src/chat/policy/outbound/index.ts#L178)

```ts
// 契约 L96：模块卸载 → 相关 pending 置 dropped
```

[src/chat/policy/outbound/index.ts:202](../src/chat/policy/outbound/index.ts#L202)

```ts
/** 对外口径的 activePolicy：auto 时给实际生效的名字（没有就 null）。 */
```

[src/chat/policy/outbound/index.ts:209](../src/chat/policy/outbound/index.ts#L209)

```ts
// ── 核心判定 ────────────────────────────────────────────────────────────
```

[src/chat/policy/outbound/index.ts:237](../src/chat/policy/outbound/index.ts#L237)

```ts
// 1) delegation：最高优先级，直接 allow，不可 defer
```

[src/chat/policy/outbound/index.ts:243](../src/chat/policy/outbound/index.ts#L243)

```ts
// reply 需要校验 chatId == to（不符视为伪造 → 按 background 保守处理）
```

[src/chat/policy/outbound/index.ts:250](../src/chat/policy/outbound/index.ts#L250)

```ts
// 2) 治理范围外（非 owner 私聊）→ allow 不治理
```

[src/chat/policy/outbound/index.ts:257](../src/chat/policy/outbound/index.ts#L257)

```ts
// 3) pass 档：旧行为直发
```

[src/chat/policy/outbound/index.ts:264](../src/chat/policy/outbound/index.ts#L264)

```ts
// 4)/5) gate / broker
```

[src/chat/policy/outbound/index.ts:268](../src/chat/policy/outbound/index.ts#L268)

```ts
// 显式选了某个策略源但它没注册：视为「有策略源但不可用」→ deny，不能悄悄 pass
```

[src/chat/policy/outbound/index.ts:272](../src/chat/policy/outbound/index.ts#L272)

```ts
// 完全没有策略源（两引擎都没启用）→ allow 但未纳管
```

[src/chat/policy/outbound/index.ts:278](../src/chat/policy/outbound/index.ts#L278)

```ts
// 有策略源但非 ready → deny，绝不静默 pass（契约 L79）
```

[src/chat/policy/outbound/index.ts:283](../src/chat/policy/outbound/index.ts#L283)

```ts
// 6) 交给策略源预占（同步）
```

[src/chat/policy/outbound/index.ts:302](../src/chat/policy/outbound/index.ts#L302)

```ts
// 7) broker 档 + 调用方允许 defer → 进账本排队
```

[src/chat/policy/outbound/index.ts:340](../src/chat/policy/outbound/index.ts#L340)

```ts
// 契约：任何意外都收敛成 deny，不抛
```

[src/chat/policy/outbound/index.ts:347](../src/chat/policy/outbound/index.ts#L347)

```ts
/** 内部：安全调用策略源 commit。 */
```

[src/chat/policy/outbound/index.ts:361](../src/chat/policy/outbound/index.ts#L361)

```ts
/** 内部：安全调用策略源 release。uncertain 不退款（契约 L41）。 */
```

[src/chat/policy/outbound/index.ts:393](../src/chat/policy/outbound/index.ts#L393)

```ts
// 账本状态：sent -> sent；queued -> pending；uncertain -> uncertain；failed -> failed
```

[src/chat/policy/outbound/index.ts:406](../src/chat/policy/outbound/index.ts#L406)

```ts
// 只需要「重复调用返回 settled」，历史不必无限留：清最早的
```

[src/chat/policy/outbound/index.ts:433](../src/chat/policy/outbound/index.ts#L433)

```ts
// 账本：仍 pending 的排队条目置 dropped
```

[src/chat/policy/outbound/index.ts:450](../src/chat/policy/outbound/index.ts#L450)

```ts
// ── broker / feed 显式接入（api.proactive 底层） ────────────────────────
```

[src/chat/policy/outbound/index.ts:480](../src/chat/policy/outbound/index.ts#L480)

```ts
// 治理范围外（非 owner 私聊）：仍然记账但不参与治理
```

[src/chat/policy/outbound/index.ts:483](../src/chat/policy/outbound/index.ts#L483)

```ts
// 单条文本 8KB 上限：超限直接拒绝落账（不抛错）
```

[src/chat/policy/outbound/index.ts:487](../src/chat/policy/outbound/index.ts#L487)

```ts
// 同源合并：旧 pending 置 dropped(superseded)
```

[src/chat/policy/outbound/index.ts:504](../src/chat/policy/outbound/index.ts#L504)

```ts
// gate/broker 档：把预占挂在条目上，投递成功/失败时结算
```

[src/chat/policy/outbound/index.ts:559](../src/chat/policy/outbound/index.ts#L559)

```ts
// ── 供 hub/modules 复用的辅助面（契约 L102/L108 的接线基石） ────────────
```

[src/chat/policy/outbound/index.ts:594](../src/chat/policy/outbound/index.ts#L594)

```ts
// 初始化时同步一次主人状态（历史账本可能属于旧 owner）
```

[src/chat/policy/outbound/index.ts:612](../src/chat/policy/outbound/index.ts#L612)

```ts
// 策略源
```

[src/chat/policy/outbound/index.ts:618](../src/chat/policy/outbound/index.ts#L618)

```ts
// 核心判定
```

[src/chat/policy/outbound/index.ts:622](../src/chat/policy/outbound/index.ts#L622)

```ts
// broker / feed
```

[src/chat/policy/outbound/index.ts:626](../src/chat/policy/outbound/index.ts#L626)

```ts
// 宿主投递器与补发（可选能力：注入投递器后 submit 会自己发，模块零负担）
```

[src/chat/policy/outbound/index.ts:629](../src/chat/policy/outbound/index.ts#L629)

```ts
// 辅助
```

[src/chat/policy/outbound/ledger.ts:1](../src/chat/policy/outbound/ledger.ts#L1)

```ts
// 出站账本：deliveryId → 条目，负责落盘、过期清理、上限裁剪与作废。
```

[src/chat/policy/outbound/ledger.ts:20](../src/chat/policy/outbound/ledger.ts#L20)

```ts
/** 读账本文件；任何异常都退回空账本（服务不因磁盘问题挂掉）。 */
```

[src/chat/policy/outbound/ledger.ts:42](../src/chat/policy/outbound/ledger.ts#L42)

```ts
/** 同步落盘账本；失败只记日志不抛（契约：持久化不得阻塞/打断调用）。 */
```

[src/chat/policy/outbound/ledger.ts:72](../src/chat/policy/outbound/ledger.ts#L72)

```ts
/** 状态迁移：只改内存，调用方决定何时落盘。 */
```

[src/chat/policy/outbound/ledger.ts:81](../src/chat/policy/outbound/ledger.ts#L81)

```ts
/** TTL 过期清理：pending 超 TTL 置 expired。 */
```

[src/chat/policy/outbound/ledger.ts:97](../src/chat/policy/outbound/ledger.ts#L97)

```ts
/** 上限裁剪：超 200 条时优先清最老的非 pending（pending 受 TTL 保护）。 */
```

[src/chat/policy/outbound/ledger.ts:115](../src/chat/policy/outbound/ledger.ts#L115)

```ts
/** 作废：模块卸载 / ownerQQ 变更 → 相关 pending 置 dropped。predicate 为真且仍 pending 的条目才动。 */
```

[src/chat/policy/outbound/ledger.ts:128](../src/chat/policy/outbound/ledger.ts#L128)

```ts
/** 同源合并：同幂等键且旧条目仍 pending → 旧条目 dropped(superseded)。 */
```

[src/chat/policy/outbound/status.ts:6](../src/chat/policy/outbound/status.ts#L6)

```ts
/** 查一条投递的状态。 */
```

[src/chat/policy/outbound/status.ts:31](../src/chat/policy/outbound/status.ts#L31)

```ts
/** 账本快照（面板用），按 at 升序。 */
```

[src/chat/policy/outbound/status.ts:44](../src/chat/policy/outbound/status.ts#L44)

```ts
/** 面板/日志读状态。 */
```

[src/chat/policy/outbound/status.ts:49](../src/chat/policy/outbound/status.ts#L49)

```ts
// 惰性比对主人身份：变了先把旧 pending 作废，面板与判定口径一致
```

[src/chat/policy/outbound/status.ts:70](../src/chat/policy/outbound/status.ts#L70)

```ts
// 账本统计前先做一次 TTL 与上限维护（只读调用也不该返回脏数据）
```

[src/chat/policy/proactive/budget.ts:1](../src/chat/policy/proactive/budget.ts#L1)

```ts
// 共享预算域：按 room 一份，两个策略源竞争同一份额度。
```

[src/chat/policy/proactive/budget.ts:19](../src/chat/policy/proactive/budget.ts#L19)

```ts
// ---------------- 共享预算域（按 room 唯一） ----------------
```

[src/chat/policy/proactive/budget.ts:31](../src/chat/policy/proactive/budget.ts#L31)

```ts
// 全局共享硬上限（默认不限）；各策略源自己的日额度仍在策略源内判，避免互相削额度
```

[src/chat/policy/proactive/budget.ts:35](../src/chat/policy/proactive/budget.ts#L35)

```ts
// 预占中；**不落盘生效**——重启一律视为未结算，见 persist()
```

[src/chat/policy/proactive/budget.ts:86](../src/chat/policy/proactive/budget.ts#L86)

```ts
/** 硬上限快照：globalDailyMax = 共享域自己的上限；minGapMs = 全局最小间隔。 */
```

[src/chat/policy/proactive/budget.ts:181](../src/chat/policy/proactive/budget.ts#L181)

```ts
/** 重启/测试用：清掉进程内共享预算单例（不影响已落盘文件）。 */
```

[src/chat/policy/proactive/helpers.ts:1](../src/chat/policy/proactive/helpers.ts#L1)

```ts
// 策略源共用的小工具与常量：额度、时间键、JSON 读写。
```

[src/chat/policy/proactive/helpers.ts:10](../src/chat/policy/proactive/helpers.ts#L10)

```ts
// reserve 的 reason 全集（契约 §2），reasonText 只翻译这几个 + 'settled'
```

[src/chat/policy/proactive/helpers.ts:24](../src/chat/policy/proactive/helpers.ts#L24)

```ts
// ---------------- 小工具（自带实现，不依赖 src/core） ----------------
```

[src/chat/policy/proactive/helpers.ts:36](../src/chat/policy/proactive/helpers.ts#L36)

```ts
/** 本地日期键（跨天重置次数用；与 purpose/engine.js 的 localDateKey 同口径）。 */
```

[src/chat/policy/proactive/helpers.ts:42](../src/chat/policy/proactive/helpers.ts#L42)

```ts
/** dataDir 允许传字符串或函数（模块 api.dataDir 是函数），空值 → 内存模式。 */
```

[src/chat/policy/proactive/helpers.ts:54](../src/chat/policy/proactive/helpers.ts#L54)

```ts
/** now 允许传数字（冻结时间，测试友好）、函数（生产）或省略（Date.now）。 */
```

[src/chat/policy/proactive/helpers.ts:77](../src/chat/policy/proactive/helpers.ts#L77)

```ts
/** 先写临时文件再改名：断电/并发下不会留下半截 JSON；写失败只记日志，不影响内存态。 */
```

[src/chat/policy/proactive/helpers.ts:101](../src/chat/policy/proactive/helpers.ts#L101)

```ts
/** 上限语义：0 / 负数 / 非法值 = 不限（Infinity）。purpose 的 dailyMax 就是这层语义。 */
```

[src/chat/policy/proactive/purpose.ts:3](../src/chat/policy/proactive/purpose.ts#L3)

```ts
// 目的引擎策略源：清醒窗口、每日生成尝试额度与逻辑发言额度。
```

[src/chat/policy/proactive/purpose.ts:34](../src/chat/policy/proactive/purpose.ts#L34)

```ts
// ---------------- 目的引擎策略源 ----------------
```

[src/chat/policy/proactive/purpose.ts:41](../src/chat/policy/proactive/purpose.ts#L41)

```ts
// 生成尝试额度：每次真正走到「投递生成」都算一次（含沉默/失败），沿用 markPurposeDelivered 语义
```

[src/chat/policy/proactive/purpose.ts:43](../src/chat/policy/proactive/purpose.ts#L43)

```ts
// 逻辑发言额度：只有 reserve 成功并 commit 结算才占用
```

[src/chat/policy/proactive/purpose.ts:110](../src/chat/policy/proactive/purpose.ts#L110)

```ts
// 首次启用：从引擎自己的状态里接管当日已用次数与排程，避免重启后额度被「重置」再发一次
```

[src/chat/policy/proactive/purpose.ts:138](../src/chat/policy/proactive/purpose.ts#L138)

```ts
/** 配置 → 门闸参数（与 purpose/module.js 的 purposeConfig 同口径，这里自带一份）。 */
```

[src/chat/policy/proactive/purpose.ts:160](../src/chat/policy/proactive/purpose.ts#L160)

```ts
/** 引擎侧 evaluatePurposeTick 的 reason → 契约 reason 的映射。 */
```

[src/chat/policy/proactive/purpose.ts:183](../src/chat/policy/proactive/purpose.ts#L183)

```ts
// 注入了引擎就给引擎判（口径以引擎为准）；否则用自带同口径实现
```

[src/chat/policy/proactive/purpose.ts:221](../src/chat/policy/proactive/purpose.ts#L221)

```ts
/** 下一次开口时刻：引擎能算就用引擎，否则按 gapMin~gapMax 抖动，落在安静时段推到窗口开始。 */
```

[src/chat/policy/proactive/purpose.ts:235](../src/chat/policy/proactive/purpose.ts#L235)

```ts
/* 引擎算不出来就回落自带实现 */
```

[src/chat/policy/proactive/purpose.ts:255](../src/chat/policy/proactive/purpose.ts#L255)

```ts
/** 四态：error（读配置/读状态炸了）> configured（已注册未启用）> running（有预占在途）> ready */
```

[src/chat/policy/proactive/purpose.ts:290](../src/chat/policy/proactive/purpose.ts#L290)

```ts
/** 原子预占：同步返回，内部状态同步变更。 */
```

[src/chat/policy/proactive/purpose.ts:304](../src/chat/policy/proactive/purpose.ts#L304)

```ts
// 先挂起（占住本地逻辑发言额度），再抢共享域：共享域拒绝就立刻撤回本地挂起
```

[src/chat/policy/proactive/purpose.ts:364](../src/chat/policy/proactive/purpose.ts#L364)

```ts
/** 未发送释放：退逻辑发言额度（本来就没占），不影响生成尝试额度。 */
```

[src/chat/policy/proactive/purpose.ts:394](../src/chat/policy/proactive/purpose.ts#L394)

```ts
/* 镜像失败不影响本策略账本 */
```

[src/chat/policy/proactive/purpose.ts:456](../src/chat/policy/proactive/purpose.ts#L456)

```ts
// 面板显示「为什么现在不发」：最近一次拒绝的 reason 键与中文说明（设计稿 §8.1）。
```

[src/chat/policy/room-settings.ts:59](../src/chat/policy/room-settings.ts#L59)

```ts
// Only configured leaves override the shared form. Permissions and the override table are separate.
```

[src/chat/policy/rules/access.ts:38](../src/chat/policy/rules/access.ts#L38)

```ts
/** members allows ordinary participants to work with attachments from this group. */
```

[src/chat/policy/rules/delegation.ts:17](../src/chat/policy/rules/delegation.ts#L17)

```ts
/** 指令的授权键：内置表与 sing 用名字，其他插件用 ext:模块:名字。 */
```

[src/chat/policy/rules/delegation.ts:38](../src/chat/policy/rules/delegation.ts#L38)

```ts
/** 私聊里被主人单独授权的命令：任何平台、任何 Bot 都按同一张表判定。 */
```

[src/chat/policy/rules/group-settings.ts:70](../src/chat/policy/rules/group-settings.ts#L70)

```ts
/** 输入先完整验证，再规划本群的接话设置。名单独立管理。 */
```

[src/chat/policy/rules/group-settings.ts:92](../src/chat/policy/rules/group-settings.ts#L92)

```ts
// /quiet 留下的零概率不能让「开启」名存实亡；只为这一个群恢复基础概率。
```

[src/chat/policy/rules/group-settings.ts:95](../src/chat/policy/rules/group-settings.ts#L95)

```ts
// 旧配置把窗口开关绑在概率上；恢复概率时，未指定的窗口行为仍须保持原样。
```

[src/chat/policy/rules/group-settings.ts:110](../src/chat/policy/rules/group-settings.ts#L110)

```ts
// 移出白名单不抹掉限制：旧的“加白”入口不能悄悄把仅模块群恢复成 AI 聊天。
```

[src/chat/policy/rules/group.ts:1](../src/chat/policy/rules/group.ts#L1)

```ts
// 群聊回复策略：什么时候必回、什么时候插话、什么时候闭嘴。纯函数，便于测试。
```

[src/chat/policy/rules/group.ts:6](../src/chat/policy/rules/group.ts#L6)

```ts
// 无人叫时主动加入话题
```

[src/chat/policy/rules/group.ts:7](../src/chat/policy/rules/group.ts#L7)

```ts
// null 保留旧设置：插话概率 > 0 时才允许窗口内接话
```

[src/chat/policy/rules/group.ts:8](../src/chat/policy/rules/group.ts#L8)

```ts
// 普通消息的基础插话概率（话题越相关越高，最高 80%）
```

[src/chat/policy/rules/group.ts:9](../src/chat/policy/rules/group.ts#L9)

```ts
// 两次插话至少间隔
```

[src/chat/policy/rules/group.ts:10](../src/chat/policy/rules/group.ts#L10)

```ts
// 每群每小时插话上限
```

[src/chat/policy/rules/group.ts:17](../src/chat/policy/rules/group.ts#L17)

```ts
// 最近 activeWindowSec 内至少有这么多条消息才算「群里在聊」
```

[src/chat/policy/rules/group.ts:19](../src/chat/policy/rules/group.ts#L19)

```ts
// 话题相关度：群里正在聊的东西和她有关（碰到她感兴趣的话题、或者她记得相关的事），才可能插话
```

[src/chat/policy/rules/group.ts:21](../src/chat/policy/rules/group.ts#L21)

```ts
// 相关度低于这个就不插话（0 = 不看话题，纯随机）
```

[src/chat/policy/rules/group.ts:22](../src/chat/policy/rules/group.ts#L22)

```ts
// 没人再叫她时最多连着接几次。该不该停由她自己判断，这里只防失控
```

[src/chat/policy/rules/group.ts:23](../src/chat/policy/rules/group.ts#L23)

```ts
// 安全刹车：burstWindowSec 秒内她最多说这么多次，超了就歇着（明确被叫到除外），只防失控
```

[src/chat/policy/rules/group.ts:26](../src/chat/policy/rules/group.ts#L26)

```ts
// 每群每小时 @/唤醒词必回次数上限，超过就不回（主人说话不受限，也不计入）；0 = 不限制
```

[src/chat/policy/rules/group.ts:42](../src/chat/policy/rules/group.ts#L42)

```ts
/** 合并全局策略和单群覆盖。 */
```

[src/chat/policy/rules/group.ts:99](../src/chat/policy/rules/group.ts#L99)

```ts
// @ 了别人（没 @ 她）：不算在叫她，但仍走正常插话判断
```

[src/chat/policy/rules/group.ts:106](../src/chat/policy/rules/group.ts#L106)

```ts
// 明确被叫到（@、引用、叫名字、被追问）不算她主动接话，刹车不拦；刹车只拦她自己想插话
```

[src/chat/policy/rules/group.ts:116](../src/chat/policy/rules/group.ts#L116)

```ts
// 每小时 @/唤醒词必回上限：这小时被叫的次数够多了就闭嘴。主人说话不受限（主人的必回也不计入）
```

[src/chat/policy/rules/group.ts:147](../src/chat/policy/rules/group.ts#L147)

```ts
// 话题和她有关才插，越相关越容易插（不传 relevance 时按「不看话题」处理，兼容旧调用）
```

[src/chat/policy/rules/group.ts:164](../src/chat/policy/rules/group.ts#L164)

```ts
/** 本批唯一直接请求者，只读真实 QQ 元数据；不受自动引用的展示策略影响。 */
```

[src/chat/policy/rules/group.ts:172](../src/chat/policy/rules/group.ts#L172)

```ts
/** 接话时给她的提示：告诉她已经连着说了几次没人理，让她自己判断要不要停。 */
```

[src/chat/policy/rules/group.ts:178](../src/chat/policy/rules/group.ts#L178)

```ts
/** 同一段里有重名的人时提醒她按 QQ 号分：名字一样时她很容易忽略括号。 */
```

[src/chat/policy/rules/group.ts:191](../src/chat/policy/rules/group.ts#L191)

```ts
// 她在每个群里的身份（群主 / 管理员 / 普通成员）：决定能不能做群管。查一次缓存 10 分钟。
```

[src/chat/policy/rules/group.ts:197](../src/chat/policy/rules/group.ts#L197)

```ts
// groupId → { role, at }
```

[src/chat/policy/rules/group.ts:207](../src/chat/policy/rules/group.ts#L207)

```ts
/** 查身份（会等结果）。查不到返回 ''。 */
```

[src/chat/policy/rules/group.ts:220](../src/chat/policy/rules/group.ts#L220)

```ts
/** 同步拿缓存（给每轮上下文用），过期就顺手在后台刷新。 */
```

[src/chat/policy/rules/permission.ts:29](../src/chat/policy/rules/permission.ts#L29)

```ts
/** 只更新指定对象、指定权限，保留同时来自 QQ 或设置页的其他改动。 */
```

[src/chat/policy/rules/permission.ts:52](../src/chat/policy/rules/permission.ts#L52)

```ts
/** 批量加入私聊白名单，不改动已有的功能和命令授权。 */
```

[src/chat/policy/rules/sticker.ts:35](../src/chat/policy/rules/sticker.ts#L35)

```ts
// 纯表情本身就是完整回复；实验模式下不把整轮回复抽没。空回复不算。
```

[src/chat/reply/context/reply-marker.ts:12](../src/chat/reply/context/reply-marker.ts#L12)

```ts
// 解析时宽容一点：模型偶尔会写成 [[REPLY]] / 【REPLY】 或带空格。
```

[src/chat/reply/context/reply-marker.ts:19](../src/chat/reply/context/reply-marker.ts#L19)

```ts
/** 注入给模型的格式要求（放在系统提示里，不动人格文件）。 */
```

[src/chat/reply/context/reply-marker.ts:50](../src/chat/reply/context/reply-marker.ts#L50)

```ts
/** 去掉标记本身（防止模型把标记留在正文里发出去）。 */
```

[src/chat/reply/context/time-context.ts:1](../src/chat/reply/context/time-context.ts#L1)

```ts
/** 每轮生成一行本机时间；不要注册为常驻上下文。 */
```

[src/chat/reply/format/code-fences.ts:36](../src/chat/reply/format/code-fences.ts#L36)

```ts
// In multiline code a marker embedded in a source line is literal.
```

[src/chat/reply/format/code-fences.ts:53](../src/chat/reply/format/code-fences.ts#L53)

```ts
/** Keep literal code separate while projecting or formatting its surrounding prose. */
```

[src/chat/reply/format/messages.ts:26](../src/chat/reply/format/messages.ts#L26)

```ts
// Ignore literal markup in code samples while retaining source offsets.
```

[src/chat/reply/format/messages.ts:33](../src/chat/reply/format/messages.ts#L33)

```ts
// Legacy action tags may be unpaired. They are interpreted by parseReply after framing.
```

[src/chat/reply/format/messages.ts:45](../src/chat/reply/format/messages.ts#L45)

```ts
/** Only complete top-level envelopes authorize an assistant message for delivery. */
```

[src/chat/reply/format/parse.ts:1](../src/chat/reply/format/parse.ts#L1)

```ts
// 解析一轮回复：拆气泡、认语音/表情/戳一戳/引用，并给出「她说过的话」的一行文本。
```

[src/chat/reply/format/parse.ts:10](../src/chat/reply/format/parse.ts#L10)

```ts
/** 模型偶尔把协议标签写成中文参数语法（<参数 name="sticker">名字<参数>）；转成可解析标签。 */
```

[src/chat/reply/format/parse.ts:19](../src/chat/reply/format/parse.ts#L19)

```ts
/** 解析一轮回复；在拆气泡/语音前清洗，避免协议里的竖线被误作气泡分隔符。 */
```

[src/chat/reply/format/parse.ts:23](../src/chat/reply/format/parse.ts#L23)

```ts
// 模型偶尔把换行写成 HTML `<br>`：当真正的换行处理；代码示例里的字面量保留。
```

[src/chat/reply/format/parse.ts:30](../src/chat/reply/format/parse.ts#L30)

```ts
// 工具显式指定语音：仍经过同一份清洗，但正文不再当作媒体/气泡指令解析。
```

[src/chat/reply/format/parse.ts:37](../src/chat/reply/format/parse.ts#L37)

```ts
// 等着挂到下一条气泡上的「引用回复」编号
```

[src/chat/reply/format/parse.ts:50](../src/chat/reply/format/parse.ts#L50)

```ts
// Keep adapter-specific lookups (member IDs, sticker library, platform faces) in the existing delivery path.
```

[src/chat/reply/format/parse.ts:52](../src/chat/reply/format/parse.ts#L52)

```ts
// Text-only delivery flattens inline styling without introducing another message.
```

[src/chat/reply/format/parse.ts:62](../src/chat/reply/format/parse.ts#L62)

```ts
// 依次切出 poke / reply / voice / sticker / markdown 图片，其余是文字
```

[src/chat/reply/format/parse.ts:68](../src/chat/reply/format/parse.ts#L68)

```ts
// In model replies an implicit text node cannot request a media action.
```

[src/chat/reply/format/parse.ts:97](../src/chat/reply/format/parse.ts#L97)

```ts
// 模型常写成「[表情: 无语死鱼脸]」而不是 <sticker:…>：按表情名尝试匹配，匹配不到宁可不发，也不能把描述当文字发出去。
```

[src/chat/reply/format/parse.ts:101](../src/chat/reply/format/parse.ts#L101)

```ts
// <text> 只是「这段是文字」的显式写法，里面照常拆行。
```

[src/chat/reply/format/parse.ts:114](../src/chat/reply/format/parse.ts#L114)

```ts
// 一轮最多引用一次，多的去掉（大多数时候正常发就好）
```

[src/chat/reply/format/parse.ts:169](../src/chat/reply/format/parse.ts#L169)

```ts
/** 优先合并靠后的相邻文字，尽量收在 5 条内。媒体和新的引用各自保留位置。 */
```

[src/chat/reply/format/parse.ts:174](../src/chat/reply/format/parse.ts#L174)

```ts
// 从后往前挑可以合并的边界，纯文字仍然先保留前四条。
```

[src/chat/reply/format/parse.ts:203](../src/chat/reply/format/parse.ts#L203)

```ts
// 像列表 / 步骤的多行内容（一大半以数字或符号开头）也整段发
```

[src/chat/reply/format/parse.ts:233](../src/chat/reply/format/parse.ts#L233)

```ts
// 写坏的引用标签、落单的 <text> 直接去掉；混在正文里的沉默标记也全部剥掉，整行只剩标记时按沉默跳过。
```

[src/chat/reply/format/parse.ts:252](../src/chat/reply/format/parse.ts#L252)

```ts
/** 对方是不是明确要她发语音（「用语音说」「发个语音」「语音回我」……）。 */
```

[src/chat/reply/format/parse.ts:266](../src/chat/reply/format/parse.ts#L266)

```ts
// 大约每秒 9 个字
```

[src/chat/reply/format/sanitize.ts:21](../src/chat/reply/format/sanitize.ts#L21)

```ts
// 用完整日期再裁出 MM-DD，比单取月/日稳妥：sv-SE 单独取月日会给出 06/11（日在前）
```

[src/chat/reply/format/sanitize.ts:29](../src/chat/reply/format/sanitize.ts#L29)

```ts
/** 当天只给时刻，跨天补日期：`21:34` / `昨天 21:34` / `11-06 21:34` / `2025-12-31 23:59`。 */
```

[src/chat/reply/format/sanitize.ts:41](../src/chat/reply/format/sanitize.ts#L41)

```ts
/** 去掉 Markdown 痕迹，保留文字本身。 */
```

[src/chat/reply/format/sanitize.ts:67](../src/chat/reply/format/sanitize.ts#L67)

```ts
// 图片发出 / 图片已发出 / 图片发出来了 / 图片发送成功 / 照片发你了 / 图片给你发过去了 / 图发你了
```

[src/chat/reply/format/sanitize.ts:78](../src/chat/reply/format/sanitize.ts#L78)

```ts
// 发了图 / 发了一张新图 / 发图了 / 传图了
```

[src/chat/reply/format/sanitize.ts:87](../src/chat/reply/format/sanitize.ts#L87)

```ts
// 我发图给你 / 发照片给你了
```

[src/chat/reply/format/sanitize.ts:107](../src/chat/reply/format/sanitize.ts#L107)

```ts
// 照片拍好了 / 图片已经拍完了
```

[src/chat/reply/format/sanitize.ts:111](../src/chat/reply/format/sanitize.ts#L111)

```ts
// 照片拍给你了 / 图片拍给你了
```

[src/chat/reply/format/sanitize.ts:124](../src/chat/reply/format/sanitize.ts#L124)

```ts
/** 假媒体动作在原文里的删除区间；代码块/行内代码中的示例保持原样。 */
```

[src/chat/reply/format/sanitize.ts:128](../src/chat/reply/format/sanitize.ts#L128)

````ts
// 代码围栏（``` / ~~~）和行内代码里的示例原样保留。
````

[src/chat/reply/format/sanitize.ts:153](../src/chat/reply/format/sanitize.ts#L153)

```ts
/** 洗掉模型漏出来的内部标记与消息编号：行首连标点一起清，行中行尾留个空格；洗完是空的就当「这次不说话」。 */
```

[src/chat/reply/format/sanitize.ts:174](../src/chat/reply/format/sanitize.ts#L174)

```ts
/** 收集 state 标签的删除区间：成对的开闭标签连中间内容一起删，孤立标签只删标签本身。 */
```

[src/chat/reply/format/sanitize.ts:198](../src/chat/reply/format/sanitize.ts#L198)

```ts
/** 是不是「这次不说话」：整条只由沉默标记、空白、标点组成才算。 */
```

[src/chat/reply/format/sanitize.ts:200](../src/chat/reply/format/sanitize.ts#L200)

```ts
// 标记周边通常还跟着空格：一起带走，免得剥完正文留下「嗯  我在」这种多空格。
```

[src/chat/reply/format/sanitize.ts:226](../src/chat/reply/format/sanitize.ts#L226)

```ts
/** 剥掉正文里残留的沉默标记；整条只有标记时会变成空串，由 isSilence 判沉默。 */
```

[src/chat/reply/format/sanitize.ts:231](../src/chat/reply/format/sanitize.ts#L231)

```ts
/** 沉默标记的删除区间：统一出站清洗按原文坐标并进 cuts，消息段映射才不会错位。 */
```

[src/chat/reply/format/sanitize.ts:247](../src/chat/reply/format/sanitize.ts#L247)

```ts
/** 收集目的引擎备忘块的删除区间：≥2 个备忘头时，从第一个头删到末尾；不足 2 个不动。 */
```

[src/chat/reply/format/sanitize.ts:280](../src/chat/reply/format/sanitize.ts#L280)

```ts
/** 落单的 ACP 开/闭标签（含自闭合），只删标签本身。 */
```

[src/chat/reply/format/sanitize.ts:325](../src/chat/reply/format/sanitize.ts#L325)

```ts
// 顺序有讲究：先整段配对的（含编号），再落单标签，最后才是属性尾巴。
```

[src/chat/reply/format/sanitize.ts:328](../src/chat/reply/format/sanitize.ts#L328)

```ts
// 属性尾巴与时间残片都带了前导空白/括号：只删残片本身，前导字符留着（它是正文里的正常分隔）。
```

[src/chat/reply/format/sanitize.ts:334](../src/chat/reply/format/sanitize.ts#L334)

```ts
// 完好标签内部：交给上面的 acp 标签规则，别切一半
```

[src/chat/reply/format/sanitize.ts:341](../src/chat/reply/format/sanitize.ts#L341)

```ts
/** 这段文本里还有没有 ACP 标记可剥（出口断言与日志用，不做删除）。 */
```

[src/chat/reply/format/sanitize.ts:346](../src/chat/reply/format/sanitize.ts#L346)

```ts
/** 剥掉 ACP 标记（幂等）：出口层用，返回剥干净的文本。 */
```

[src/chat/reply/format/sanitize.ts:359](../src/chat/reply/format/sanitize.ts#L359)

```ts
// 「解释格式/示例」的上下文：这类回答里的代码块/示例不该被工具删除掏空。
```

[src/chat/reply/format/sanitize.ts:364](../src/chat/reply/format/sanitize.ts#L364)

```ts
/** 代码围栏 / 行内代码范围：解释语境下里面的工具示例保留。 */
```

[src/chat/reply/format/sanitize.ts:385](../src/chat/reply/format/sanitize.ts#L385)

```ts
// QQ 对话的旧模型指令由 parseReply 与 mentions 消费；遮蔽只影响语法检查的那份副本。
```

[src/chat/reply/format/sanitize.ts:400](../src/chat/reply/format/sanitize.ts#L400)

```ts
/** 所有投递路径共用这一份清洗，区间也交给消息段出口使用。 */
```

[src/chat/reply/format/sanitize.ts:405](../src/chat/reply/format/sanitize.ts#L405)

```ts
// 假媒体动作（「（图片发出）」「（拍了一张新的）」）是纯文字描写，按原文坐标并进同一份区间表。
```

[src/chat/reply/format/sanitize.ts:407](../src/chat/reply/format/sanitize.ts#L407)

```ts
// time-context 注入不是提示词复读，主人私聊的复读豁免不该放过它，这里直接并进必删区间。
```

[src/chat/reply/format/sanitize.ts:410](../src/chat/reply/format/sanitize.ts#L410)

```ts
// 沉默标记也按区间删：turn/end 之外（空间说说、模块代发等）同样不能把标记当正文发出去。
```

[src/chat/reply/format/sanitize.ts:413](../src/chat/reply/format/sanitize.ts#L413)

```ts
// 模型自己编的格式化聊天记录同样不是提示词复读，按整行删除，避免冒充「对方发言」。
```

[src/chat/reply/format/sanitize.ts:420](../src/chat/reply/format/sanitize.ts#L420)

```ts
// 图片句柄与真实附件路径同样在这一层一次收干净。
```

[src/chat/reply/format/sanitize.ts:431](../src/chat/reply/format/sanitize.ts#L431)

```ts
// 主人问设定时保留带解释的完整回答，仅整条复读才拦。
```

[src/chat/reply/format/sanitize.ts:436](../src/chat/reply/format/sanitize.ts#L436)

```ts
// 将清洗后的坐标映射回原消息，防止跨文字段或工具与复读混排时错删。
```

[src/chat/reply/format/sanitize.ts:447](../src/chat/reply/format/sanitize.ts#L447)

```ts
// 只有沉默标记/state 标签/中文时间注入/伪造聊天记录/假媒体动作时按正常沉默或内部残留处理，不要误报成工具调用或提示词复读。
```

[src/chat/reply/format/sanitize.ts:461](../src/chat/reply/format/sanitize.ts#L461)

```ts
/** 出站正文上限：模型失控时（2026-11-13 08:02 一次吐出 48263 字「在吗」）别把整段原样甩给 OneBot。 */
```

[src/chat/reply/format/speech.ts:18](../src/chat/reply/format/speech.ts#L18)

```ts
// 相邻的文字段合并；整条只剩空白的文字段去掉
```

[src/chat/reply/format/speech.ts:34](../src/chat/reply/format/speech.ts#L34)

```ts
/** 去掉文字里的 <face:…> 标签（系统表情关着时用）。 */
```

[src/chat/reply/format/speech.ts:37](../src/chat/reply/format/speech.ts#L37)

```ts
/** 语音文本收尾：去掉 <voice> 标签、连续空格、首尾空白。 */
```

[src/chat/reply/format/speech.ts:57](../src/chat/reply/format/speech.ts#L57)

```ts
// 7 位以上的连续数字不念：正常说话里没有这么长的数，基本都是 QQ 号、手机号这类号码（#6：语音把群友 QQ 号念出来）
```

[src/chat/reply/format/speech.ts:59](../src/chat/reply/format/speech.ts#L59)

```ts
// 括号里成段的东西整块摘掉：只擦括号符号的话，TTS 会把「鳍耳竖起来」这类动作描写照念出来。
```

[src/chat/reply/format/speech.ts:65](../src/chat/reply/format/speech.ts#L65)

```ts
/** 念之前把符号串擦掉；擦完只剩标点（比如一条语音只有颜文字）就返回空串，由调用方改发文字。 */
```

[src/chat/reply/format/speech.ts:107](../src/chat/reply/format/speech.ts#L107)

```ts
// 不是标签：emoji / 国旗 / 键帽，要补发
```

[src/chat/reply/format/speech.ts:108](../src/chat/reply/format/speech.ts#L108)

```ts
// 只留开头标签，</face> 不补发
```

[src/chat/reply/format/speech.ts:109](../src/chat/reply/format/speech.ts#L109)

```ts
// @ 人单独补发
```

[src/chat/reply/format/tool-ranges.ts:18](../src/chat/reply/format/tool-ranges.ts#L18)

```ts
// 行内代码可能出现在围栏前面；后续按区间切分必须按起点排序并合并重叠。
```

[src/chat/reply/format/tool-ranges.ts:30](../src/chat/reply/format/tool-ranges.ts#L30)

```ts
/** 跨聊天工具的发送前校验：代码示例不算指令，残缺/嵌套/跨气泡的语音标签不直接外发。 */
```

[src/chat/reply/format/tool-ranges.ts:46](../src/chat/reply/format/tool-ranges.ts#L46)

```ts
/** 只识别工具协议标签；普通的 <、|、HTML 和聊天控制标签不在这里处理。 */
```

[src/chat/reply/format/tool-ranges.ts:50](../src/chat/reply/format/tool-ranges.ts#L50)

```ts
// 闭合标签可能是 </invoke>、</|DSML|invoke>、<|DSML|/invoke>：斜杠可能在前缀前或前缀后
```

[src/chat/reply/format/tool-ranges.ts:54](../src/chat/reply/format/tool-ranges.ts#L54)

```ts
// 先去掉最前面的斜杠（</invoke>、</|DSML|invoke>），再剥 DSML / antml 前缀，最后再处理前缀后的多余斜杠。
```

[src/chat/reply/format/tool-ranges.ts:59](../src/chat/reply/format/tool-ranges.ts#L59)

```ts
// </|DSML|/invoke> 这类多余斜杠；<tool_call/> 自闭合
```

[src/chat/reply/format/tool-ranges.ts:61](../src/chat/reply/format/tool-ranges.ts#L61)

```ts
// 成对开始/结束标记：|tool_calls_begin|、<|tool▁calls▁begin|>、DSML 前缀版
```

[src/chat/reply/format/tool-ranges.ts:66](../src/chat/reply/format/tool-ranges.ts#L66)

```ts
// 内部推理标记：begin_of_thought / end_of_thought / thinking / <|/thinking|>
```

[src/chat/reply/format/tool-ranges.ts:69](../src/chat/reply/format/tool-ranges.ts#L69)

```ts
// 标签名内部可能被插了全角空格/换行（<in　voke>、<in\nvoke>）；去掉属性部分再认协议名
```

[src/chat/reply/format/tool-ranges.ts:81](../src/chat/reply/format/tool-ranges.ts#L81)

```ts
/** 单次线性括号扫描：只收集配平的 {…} / […] 区间（含单引号/双引号字符串边界）。 */
```

[src/chat/reply/format/tool-ranges.ts:93](../src/chat/reply/format/tool-ranges.ts#L93)

```ts
// 单引号不跨行，避免句子里的撇号吞掉后面
```

[src/chat/reply/format/tool-ranges.ts:109](../src/chat/reply/format/tool-ranges.ts#L109)

```ts
/** 严格 JSON 不行时，容忍单引号 / 无引号 key / Python 的 True/False/None（模型常这么写调用）。 */
```

[src/chat/reply/format/tool-ranges.ts:131](../src/chat/reply/format/tool-ranges.ts#L131)

```ts
/** 解释/示例语境里，代码块或示例里的工具写法保留；其余照旧删除。 */
```

[src/chat/reply/format/tool-ranges.ts:137](../src/chat/reply/format/tool-ranges.ts#L137)

```ts
// 解释句里提到的单个标签名（「在提示词里写 <invoke> 会怎样」）不当调用删
```

[src/chat/reply/format/tool-ranges.ts:148](../src/chat/reply/format/tool-ranges.ts#L148)

```ts
/** 无标记思考的保守清洗：只删明确的思考标签/括号段、带元信息的标签行，以及「最终回答」前的推理开场。 */
```

[src/chat/reply/format/tool-ranges.ts:153](../src/chat/reply/format/tool-ranges.ts#L153)

```ts
// 【思考】…【/思考】、[analysis]…[/analysis] 这类显式块
```

[src/chat/reply/format/tool-ranges.ts:156](../src/chat/reply/format/tool-ranges.ts#L156)

```ts
// （思考：…）/（分析：…）这类括号内心段
```

[src/chat/reply/format/tool-ranges.ts:159](../src/chat/reply/format/tool-ranges.ts#L159)

```ts
// 单独成行的「思考过程：/分析：…」；只在带元信息时删，避免误伤正常回答里的“分析：这个方案…”
```

[src/chat/reply/format/tool-ranges.ts:165](../src/chat/reply/format/tool-ranges.ts#L165)

```ts
// 结构化推理开场 + 「最终回答：」：只保留最终回答，前面有明确元信息才触发
```

[src/chat/reply/format/tool-ranges.ts:172](../src/chat/reply/format/tool-ranges.ts#L172)

```ts
// 「用户说…」+ 空行 + 正文：把纯推理开场段落去掉
```

[src/chat/reply/format/tool-ranges.ts:179](../src/chat/reply/format/tool-ranges.ts#L179)

```ts
/** 成对调用连同参数一起去掉；孤立开/闭标签、缺少 > 的尾片只去标记，保留旁边的正常话。 */
```

[src/chat/reply/format/tool-ranges.ts:202](../src/chat/reply/format/tool-ranges.ts#L202)

```ts
// 2) JSON 调用对象：单次线性括号扫描 + 长度/预算上限，避免 O(n²)
```

[src/chat/reply/format/tool-ranges.ts:217](../src/chat/reply/format/tool-ranges.ts#L217)

```ts
// 3) 只拦整段都是「调用工具 xxx(参数)」的输出，讨论工具的正常句子保留。
```

[src/chat/reply/format/tool-ranges.ts:243](../src/chat/reply/format/tool-ranges.ts#L243)

```ts
// 已知协议标签已单独处理，这里只补通用下划线形式
```

[src/chat/reply/format/tool-ranges.ts:249](../src/chat/reply/format/tool-ranges.ts#L249)

```ts
// 5) 解释/示例语境豁免
```

[src/chat/reply/format/tool-ranges.ts:256](../src/chat/reply/format/tool-ranges.ts#L256)

````ts
// 删除只包着调用的代码围栏，避免 JSON 被删后留下 ```json 发出去。
````

[src/chat/reply/format/tool-ranges.ts:275](../src/chat/reply/format/tool-ranges.ts#L275)

```ts
/** 合并区间：排序后重叠/相接的合成一段，避免同一段文字被删两次。 */
```

[src/chat/reply/index.ts:1](../src/chat/reply/index.ts#L1)

```ts
// 回复处理统一入口：清洗在 sanitize.ts，拆条在 parse.ts。
```

[src/chat/reply/notices/relay.ts:1](../src/chat/reply/notices/relay.ts#L1)

```ts
// DSH 里有两种「要人处理」的事：工具要授权（approval/asked 审计事件）、她弹选择（ask_user_question 的 tool/call）。
```

[src/chat/reply/notices/relay.ts:14](../src/chat/reply/notices/relay.ts#L14)

```ts
/** 工作区路径规范化：大小写、末尾斜杠、正反斜杠都抹平，同一目录只算一个。 */
```

[src/chat/reply/notices/relay.ts:34](../src/chat/reply/notices/relay.ts#L34)

```ts
/** 合并窗口：每次攒批现读 config.notice.windowSec，面板改完保存即生效（不用重启）。 */
```

[src/chat/reply/notices/relay.ts:43](../src/chat/reply/notices/relay.ts#L43)

```ts
/** 这个会话的这一类事要不要上报：先看总开关，再看工作区覆盖。没配主人号就不报（发不出去）。 */
```

[src/chat/reply/notices/relay.ts:117](../src/chat/reply/notices/relay.ts#L117)

```ts
// 合并窗口现读配置：面板改了 notice.windowSec 保存后，下一次审批立即按新值走，不用重启
```

[src/chat/session-backoff.ts:1](../src/chat/session-backoff.ts#L1)

```ts
// 调度器只判断这个标识；退避状态和梯度统一由 hub 管理。
```

[src/core/bot/account-key.ts:1](../src/core/bot/account-key.ts#L1)

```ts
/** 同一机器人实例重新登录另一账号时使用独立的模型配置。 */
```

[src/core/bot/adapter/contract.ts:86](../src/core/bot/adapter/contract.ts#L86)

```ts
// 用适配器自己的实例断开：包装层只是发送闸门，不是它认识的 bot
```

[src/core/bot/adapter/registry.ts:14](../src/core/bot/adapter/registry.ts#L14)

```ts
/** 适配器投递入站消息：宿主建 Session 跑管线。 */
```

[src/core/bot/adapter/registry.ts:17](../src/core/bot/adapter/registry.ts#L17)

```ts
/** 适配器的非消息事件（加群、撤回……）。 */
```

[src/core/bot/adapter/registry.ts:19](../src/core/bot/adapter/registry.ts#L19)

```ts
/** 宿主统一包装 bot 的发送方法。 */
```

[src/core/bot/adapter/registry.ts:21](../src/core/bot/adapter/registry.ts#L21)

```ts
/** 文字转语音，给 `<voice>要念的话</voice>` 用。 */
```

[src/core/bot/adapter/registry.ts:62](../src/core/bot/adapter/registry.ts#L62)

```ts
/** 插件入口：`ctx.adapter(spec, config)` 最终走这里。 */
```

[src/core/bot/adapter/registry.ts:64](../src/core/bot/adapter/registry.ts#L64)

```ts
// 平台名可能是运行期才知道的（Satori 这种协议层适配器）
```

[src/core/bot/adapter/registry.ts:208](../src/core/bot/adapter/registry.ts#L208)

```ts
/** 面板用：只读快照，字段都转成字符串，免得前端拿到 undefined。 */
```

[src/core/bot/adapter/registry.ts:242](../src/core/bot/adapter/registry.ts#L242)

```ts
/** 有增删 / 状态可能变化时通知（面板轮询之外的第二条路）。 */
```

[src/core/bot/adapter/registry.ts:260](../src/core/bot/adapter/registry.ts#L260)

```ts
// 一个监听器抛错不影响别的
```

[src/core/bot/index.ts:22](../src/core/bot/index.ts#L22)

```ts
// 老代码一直从 core/bot.ts 取这些类型，这里原样转发，别让调用方跟着改 import 路径。
```

[src/core/bot/index.ts:189](../src/core/bot/index.ts#L189)

```ts
// Published adapters may extend a separately bundled copy of Bot.
```

[src/core/bot/index.ts:199](../src/core/bot/index.ts#L199)

```ts
/** 测试桩 / 调试用：补齐资源 API，调用即抛错，只有 getSelf 返回 id。 */
```

[src/core/bot/instance/protocol.ts:8](../src/core/bot/instance/protocol.ts#L8)

```ts
// Plain-object adapters can provide their profile through getSelf() or login events.
```

[src/core/bot/instance/registry.ts:62](../src/core/bot/instance/registry.ts#L62)

```ts
// 一个监听器抛错不能影响其它监听器与宿主
```

[src/core/bot/instance/registry.ts:72](../src/core/bot/instance/registry.ts#L72)

```ts
/** The array is live. Named login keys resolve against the same array as numeric indices. */
```

[src/core/bot/send-events.ts:20](../src/core/bot/send-events.ts#L20)

```ts
// 频道 ID 与私聊用户 ID 在部分协议中不同；保留适配器最近提供的映射。
```

[src/core/config/chat-model.ts:17](../src/core/config/chat-model.ts#L17)

```ts
/** 一条选择：provider 和 model 都有才算数，否则 null（= 没指定）。 */
```

[src/core/config/chat-model.ts:40](../src/core/config/chat-model.ts#L40)

```ts
/** 配置归一化：坏数据一律当没写。 */
```

[src/core/config/console-addresses.ts:15](../src/core/config/console-addresses.ts#L15)

```ts
/** DSH accepts concrete local addresses. Resolve the legacy wildcard intent before passing it to any plugin. */
```

[src/core/config/global.ts:4](../src/core/config/global.ts#L4)

```ts
/** 指令前缀；null = 不带前缀。默认 [null, '/']。 */
```

[src/core/config/global.ts:6](../src/core/config/global.ts#L6)

```ts
/** 指令消费消息后是否继续走中间件（默认 false）。 */
```

[src/core/config/global.ts:25](../src/core/config/global.ts#L25)

```ts
/** 指令前缀：清洗成 null 或前缀字符串，空列表回落到默认。 */
```

[src/core/config/index.ts:1](../src/core/config/index.ts#L1)

```ts
// 插件配置的公共入口：默认值、归一化、持久化、密钥字段与面板视图分文件维护。
```

[src/core/config/panel.ts:10](../src/core/config/panel.ts#L10)

```ts
/** 给面板看的版本：密码 / token 不回传原文，只告诉有没有填。 */
```

[src/core/config/panel.ts:33](../src/core/config/panel.ts#L33)

```ts
/** 面板保存时：没改的密码字段（空串）保留原值。 */
```

[src/core/config/panel.ts:61](../src/core/config/panel.ts#L61)

```ts
// 明确传 null = 清空
```

[src/core/config/panel.ts:87](../src/core/config/panel.ts#L87)

```ts
// 按聊天选模型：两张表整张替换（deepMerge 会让删掉的条目又回来）
```

[src/core/config/plugin-settings.ts:6](../src/core/config/plugin-settings.ts#L6)

```ts
// A dictionary or a union branch is edited as one value. Merging its old keys would undo deletions.
```

[src/core/config/shape/defaults.ts:16](../src/core/config/shape/defaults.ts#L16)

```ts
/** 面板「服务地址」下拉里用户自添的一项。 */
```

[src/core/config/shape/defaults.ts:18](../src/core/config/shape/defaults.ts#L18)

```ts
/** 生图兜底渠道（面板可增删）。 */
```

[src/core/config/shape/defaults.ts:20](../src/core/config/shape/defaults.ts#L20)

```ts
/** 生图自定义接法的参数项：值里能用 {prompt} {model} {size} 等占位符。 */
```

[src/core/config/shape/defaults.ts:22](../src/core/config/shape/defaults.ts#L22)

```ts
/** 面板记住的小偏好（键由面板自己决定）。 */
```

[src/core/config/shape/defaults.ts:24](../src/core/config/shape/defaults.ts#L24)

```ts
/** 单个模块的开关项。 */
```

[src/core/config/shape/defaults.ts:33](../src/core/config/shape/defaults.ts#L33)

```ts
/** 替换内置模块时记下的内置版本：内置更新了就提醒一声。 */
```

[src/core/config/shape/defaults.ts:36](../src/core/config/shape/defaults.ts#L36)

```ts
/** 模块开关表：{ 模块id: {...} }，没写的算开着。 */
```

[src/core/config/shape/defaults.ts:38](../src/core/config/shape/defaults.ts#L38)

```ts
/** 自己写的模块的设置：{ 模块id: {...} }。 */
```

[src/core/config/shape/defaults.ts:48](../src/core/config/shape/defaults.ts#L48)

```ts
// 接入机器人后允许平台连接
```

[src/core/config/shape/defaults.ts:49](../src/core/config/shape/defaults.ts#L49)

```ts
// 调试：不写记忆/流水，只在日志里看；debug 日志只写进日志
```

[src/core/config/shape/defaults.ts:50](../src/core/config/shape/defaults.ts#L50)

```ts
// 搬到社区库的模块处理过没有（id → installed / skipped / kept），只处理一次
```

[src/core/config/shape/defaults.ts:56](../src/core/config/shape/defaults.ts#L56)

```ts
// 等主人回复「确认」多久（秒）：默认 300，范围 30 ~ 1800
```

[src/core/config/shape/defaults.ts:80](../src/core/config/shape/defaults.ts#L80)

```ts
// 按聊天选模型（主人在面板「模型」页设）：私聊 QQ 号 > 群号 > 所有私聊 / 所有群默认 > 上面的全局模型；没写的一级退到下一级
```

[src/core/config/shape/defaults.ts:82](../src/core/config/shape/defaults.ts#L82)

```ts
// QQ 聊天单独选择的思考档位
```

[src/core/config/shape/defaults.ts:86](../src/core/config/shape/defaults.ts#L86)

```ts
// openai / custom / minimax；codex = 实验性订阅接法（需单独登录）
```

[src/core/config/shape/defaults.ts:88](../src/core/config/shape/defaults.ts#L88)

```ts
// 面板「服务地址」下拉里用户自己添加的常用地址（官方推荐的赞助商地址固定第一项，不存这里）
```

[src/core/config/shape/defaults.ts:94](../src/core/config/shape/defaults.ts#L94)

```ts
// 工具可选构图；her 时未指定就沿用 size
```

[src/core/config/shape/defaults.ts:95](../src/core/config/shape/defaults.ts#L95)

```ts
// 每次生图自动加在前面的风格描述
```

[src/core/config/shape/defaults.ts:96](../src/core/config/shape/defaults.ts#L96)

```ts
// 只有主人能让她画
```

[src/core/config/shape/defaults.ts:97](../src/core/config/shape/defaults.ts#L97)

```ts
// 「让她画完自己看一眼」：开着才把画好的图交给她看
```

[src/core/config/shape/defaults.ts:98](../src/core/config/shape/defaults.ts#L98)

```ts
// 允许参考聊天图片 / 自己的画作来改画
```

[src/core/config/shape/defaults.ts:99](../src/core/config/shape/defaults.ts#L99)

```ts
// 明确请求动图时才允许 format=gif，普通画图仍沿用静态路径
```

[src/core/config/shape/defaults.ts:103](../src/core/config/shape/defaults.ts#L103)

```ts
// 实验性订阅接法；登录令牌独立保存在数据目录，不进入配置。
```

[src/core/config/shape/defaults.ts:109](../src/core/config/shape/defaults.ts#L109)

```ts
// 生视频：local（本地接口 video.mjs，默认）/ minimax（MiniMax H3 云端）/ custom（自定义异步任务接口）
```

[src/core/config/shape/defaults.ts:112](../src/core/config/shape/defaults.ts#L112)

```ts
// 生成前先让主人确认
```

[src/core/config/shape/defaults.ts:113](../src/core/config/shape/defaults.ts#L113)

```ts
// 先把一句话场景扩写成分镜提示词
```

[src/core/config/shape/defaults.ts:117](../src/core/config/shape/defaults.ts#L117)

```ts
// 自定义异步任务：创建 → 轮询 → 下载；占位符 {prompt} {seconds} {image} {reqid} {taskId}
```

[src/core/config/shape/defaults.ts:125](../src/core/config/shape/defaults.ts#L125)

```ts
// 按群头衔不回：勾选的群里，专属头衔正好是 title 的成员（一般是别的机器人）说话、戳她都不理。没勾群就不起作用
```

[src/core/config/shape/defaults.ts:128](../src/core/config/shape/defaults.ts#L128)

```ts
// auto = 先 edge-tts，不行用 Windows 语音；edge / windows / cosyvoice / gptsovits / volcano / breeze / minimax / http = 指定引擎（失败都会退回 Windows 语音）
```

[src/core/config/shape/defaults.ts:134](../src/core/config/shape/defaults.ts#L134)

```ts
// 通用 HTTP 引擎：GET 时地址里带 {text}；POST 时填接口地址，请求头一行一个，请求体里 {text} 自动替换（已做 JSON 转义）
```

[src/core/config/shape/defaults.ts:144](../src/core/config/shape/defaults.ts#L144)

```ts
// 站点：登录 / 领每日额度走这里（跟合成接口不是同一个域名）
```

[src/core/config/shape/defaults.ts:147](../src/core/config/shape/defaults.ts#L147)

```ts
// 云端额度：填了邮箱密码 + 打开自动领取，就每小时醒一次去领（一天最多一次）
```

[src/core/config/shape/defaults.ts:165](../src/core/config/shape/defaults.ts#L165)

```ts
// 短回复自动变语音的概率
```

[src/core/config/shape/defaults.ts:174](../src/core/config/shape/defaults.ts#L174)

```ts
// 变调半音：男声模型转女声一般 +12
```

[src/core/config/shape/defaults.ts:178](../src/core/config/shape/defaults.ts#L178)

```ts
// 回复里能夹 QQ 自带的小黄脸（<face:名字>）
```

[src/core/config/shape/defaults.ts:179](../src/core/config/shape/defaults.ts#L179)

```ts
// 自动配表情的概率；limitTagged 开启时也限制回复自带的表情
```

[src/core/config/shape/defaults.ts:180](../src/core/config/shape/defaults.ts#L180)

```ts
// 升级保持原行为；开启后按 autoChance 限制回复中的表情，不再叠加心情倍率
```

[src/core/config/shape/defaults.ts:184](../src/core/config/shape/defaults.ts#L184)

```ts
// 主动贴表情总开关，默认关
```

[src/core/config/shape/defaults.ts:185](../src/core/config/shape/defaults.ts#L185)

```ts
// 主动贴表情的概率，独立默认值
```

[src/core/config/shape/defaults.ts:186](../src/core/config/shape/defaults.ts#L186)

```ts
// 每个会话每小时最多主动贴几次
```

[src/core/config/shape/defaults.ts:187](../src/core/config/shape/defaults.ts#L187)

```ts
// 偷表情
```

[src/core/config/shape/defaults.ts:192](../src/core/config/shape/defaults.ts#L192)

```ts
// 表情库最多存多少张（QQ 收藏表情有上限），超了就清掉最少用的
```

[src/core/config/shape/defaults.ts:193](../src/core/config/shape/defaults.ts#L193)

```ts
// 收进来的图最长的边（像素）：QQ 表情本身就不大，再大只是白占内存
```

[src/core/config/shape/defaults.ts:198](../src/core/config/shape/defaults.ts#L198)

```ts
// 本地接口：数据目录 local/ 里的脚本接管这几项（文件要在、开关要开）
```

[src/core/config/shape/defaults.ts:204](../src/core/config/shape/defaults.ts#L204)

```ts
// 只在和主人的私聊里主动找你，群里不会
```

[src/core/config/shape/defaults.ts:208](../src/core/config/shape/defaults.ts#L208)

```ts
// 每个人每天最多几次；留空就是 20
```

[src/core/config/shape/defaults.ts:209](../src/core/config/shape/defaults.ts#L209)

```ts
// 主动搭话白名单：除主人外还会主动找谁（QQ 号）——目的引擎 friends 线与 memory 相识判定同读此键
```

[src/core/config/shape/defaults.ts:210](../src/core/config/shape/defaults.ts#L210)

```ts
// 她问了你一句、你一直没回时，偶尔轻轻追一句（purpose 侧读 ext.purpose.nudge ?? speakUp.nudge）
```

[src/core/config/shape/defaults.ts:212](../src/core/config/shape/defaults.ts#L212)

```ts
// 允许她在主人私聊里给自己设小闹钟
```

[src/core/config/shape/defaults.ts:213](../src/core/config/shape/defaults.ts#L213)

```ts
// 最多同时保留几条未过期的提醒（硬上限 10）
```

[src/core/config/shape/defaults.ts:214](../src/core/config/shape/defaults.ts#L214)

```ts
// 触发失败后 15 分钟内每 5 分钟重试
```

[src/core/config/shape/defaults.ts:215](../src/core/config/shape/defaults.ts#L215)

```ts
// 醒着窗口起点（全天自动任务共用的作息真相；终点 awakeTo 默认 23）
```

[src/core/config/shape/defaults.ts:216](../src/core/config/shape/defaults.ts#L216)

```ts
// 醒着窗口终点：可设 24 = 到当天结束；from===to 视为全天（不启用安静时段）
```

[src/core/config/shape/defaults.ts:237](../src/core/config/shape/defaults.ts#L237)

```ts
// 原话档案独立于摘要记忆；默认关闭，由使用者明确开启并管理保留期限。
```

[src/core/config/shape/defaults.ts:242](../src/core/config/shape/defaults.ts#L242)

```ts
// 允许从旧记忆注入说话方式/相处建议；关闭不删除记忆
```

[src/core/config/shape/defaults.ts:243](../src/core/config/shape/defaults.ts#L243)

```ts
// 非白名单群：仅记录文字供记忆整理，不开放聊天；留空不旁听
```

[src/core/config/shape/defaults.ts:247](../src/core/config/shape/defaults.ts#L247)

```ts
// 惦记尚无结果的重要事，主动聊天时顺口问问
```

[src/core/config/shape/defaults.ts:249](../src/core/config/shape/defaults.ts#L249)

```ts
// 每轮召回提示的总字数上限：它留在会话历史里，不限长会越滚越大
```

[src/core/config/shape/defaults.ts:260](../src/core/config/shape/defaults.ts#L260)

```ts
// 0 = 不传；Qwen3 / OpenAI 的 MRL 模型可以截断
```

[src/core/config/shape/defaults.ts:261](../src/core/config/shape/defaults.ts#L261)

```ts
// 方舟等单次 input 上限小，10 最稳
```

[src/core/config/shape/defaults.ts:263](../src/core/config/shape/defaults.ts#L263)

```ts
// 自定义请求头，一行一个；有 Authorization 时不再自动加 Bearer
```

[src/core/config/shape/defaults.ts:265](../src/core/config/shape/defaults.ts#L265)

```ts
// 可选精排：对已经过滤好的候选重新打分；失败/超时回退原顺序
```

[src/core/config/shape/defaults.ts:268](../src/core/config/shape/defaults.ts#L268)

```ts
// 留空复用 vector.baseUrl
```

[src/core/config/shape/defaults.ts:270](../src/core/config/shape/defaults.ts#L270)

```ts
// 留空复用 vector.apiKey
```

[src/core/config/shape/defaults.ts:274](../src/core/config/shape/defaults.ts#L274)

```ts
// 向量联想（记忆联想）：按意思给记忆建边，召回时最多带 3 条；支持多跳（A→B→C）但封顶。
```

[src/core/config/shape/defaults.ts:285](../src/core/config/shape/defaults.ts#L285)

```ts
// beta 侧新增：本地保留配置 + 面板折叠状态
```

[src/core/config/shape/defaults.ts:287](../src/core/config/shape/defaults.ts#L287)

```ts
// 面板「记忆库」里四组进阶设置的折叠状态（true = 收起）；改动会立即写回配置文件
```

[src/core/config/shape/defaults.ts:289](../src/core/config/shape/defaults.ts#L289)

```ts
// residentMaxChars / preferPersonal 为本地保留配置；extractIdleMinutes 为 0 时关闭空闲提炼；手动记忆不受容量限制
```

[src/core/config/shape/defaults.ts:292](../src/core/config/shape/defaults.ts#L292)

```ts
// 翻唱环境目录，留空 = 自动（老安装 C:\Aurabot\rvc，新安装在用户目录下）
```

[src/core/config/shape/defaults.ts:293](../src/core/config/shape/defaults.ts#L293)

```ts
// 用哪个音色（models 目录里的 .pth 文件名），留空 = 第一个
```

[src/core/config/shape/defaults.ts:294](../src/core/config/shape/defaults.ts#L294)

```ts
// 默认变调（半音）：自动定变调关着、或者测不出原唱音高时用
```

[src/core/config/shape/defaults.ts:295](../src/core/config/shape/defaults.ts#L295)

```ts
// 没指定变调时，分离出人声后按原唱男声 / 女声自动定 0 / +12 / -12
```

[src/core/config/shape/defaults.ts:296](../src/core/config/shape/defaults.ts#L296)

```ts
// 她当前音色的声线：female / male
```

[src/core/config/shape/defaults.ts:297](../src/core/config/shape/defaults.ts#L297)

```ts
// 网易云 Cookie（MUSIC_U），下会员歌用
```

[src/core/config/shape/defaults.ts:298](../src/core/config/shape/defaults.ts#L298)

```ts
// 人声分离模型
```

[src/core/config/shape/defaults.ts:299](../src/core/config/shape/defaults.ts#L299)

```ts
// 语音条最长多少秒，歌更长就截一段
```

[src/core/config/shape/defaults.ts:300](../src/core/config/shape/defaults.ts#L300)

```ts
// auto = 自动分析音频定位副歌入口（分析失败回退 30%）；head = 从头截
```

[src/core/config/shape/defaults.ts:303](../src/core/config/shape/defaults.ts#L303)

```ts
// 只有主人能点歌
```

[src/core/config/shape/defaults.ts:304](../src/core/config/shape/defaults.ts#L304)

```ts
// 留着中间文件（调试用）
```

[src/core/config/shape/defaults.ts:305](../src/core/config/shape/defaults.ts#L305)

```ts
// 安装时用的下载源：auto = 先测一下，官方源慢就用国内镜像；cn = 一直用国内镜像；off = 只用官方源
```

[src/core/config/shape/defaults.ts:307](../src/core/config/shape/defaults.ts#L307)

```ts
// 云备份：每天到点自动打包并把最新备份推到 Gitee 私有仓库（走本机 git）或 WebDAV
```

[src/core/config/shape/defaults.ts:310](../src/core/config/shape/defaults.ts#L310)

```ts
// 到点自动「打包 + 推送」；关了就只剩面板手动推
```

[src/core/config/shape/defaults.ts:314](../src/core/config/shape/defaults.ts#L314)

```ts
// Gitee 用户名
```

[src/core/config/shape/defaults.ts:315](../src/core/config/shape/defaults.ts#L315)

```ts
// 仓库名（没有的话推送时按 autoCreate 自动建私有的）
```

[src/core/config/shape/defaults.ts:316](../src/core/config/shape/defaults.ts#L316)

```ts
// 私人令牌（要 projects + repo 权限），存配置时按密钥处理
```

[src/core/config/shape/defaults.ts:317](../src/core/config/shape/defaults.ts#L317)

```ts
// 推到哪个分支
```

[src/core/config/shape/defaults.ts:318](../src/core/config/shape/defaults.ts#L318)

```ts
// 每天几点自动备份并推送
```

[src/core/config/shape/defaults.ts:319](../src/core/config/shape/defaults.ts#L319)

```ts
// 远端保留最近几份
```

[src/core/config/shape/defaults.ts:320](../src/core/config/shape/defaults.ts#L320)

```ts
// 远端没有这个仓库时自动建一个私有的
```

[src/core/config/shape/defaults.ts:321](../src/core/config/shape/defaults.ts#L321)

```ts
// 允许覆盖「已有内容但不是本工具推的」仓库（清空远端历史重推）：面板显式勾选才开
```

[src/core/config/shape/defaults.ts:330](../src/core/config/shape/defaults.ts#L330)

```ts
// 安全模式：自己写的模块一个都不加载（排查问题用）
```

[src/core/config/shape/defaults.ts:334](../src/core/config/shape/defaults.ts#L334)

```ts
// DSH 里别的会话（比如你平时写代码的会话）能用工具让她发 QQ、查记忆
```

[src/core/config/shape/defaults.ts:335](../src/core/config/shape/defaults.ts#L335)

```ts
// 开放 HTTP 接口（要带密钥）
```

[src/core/config/shape/defaults.ts:336](../src/core/config/shape/defaults.ts#L336)

```ts
// 第一次打开时自动生成
```

[src/core/config/shape/defaults.ts:337](../src/core/config/shape/defaults.ts#L337)

```ts
// 外部能发给谁：whitelist = 白名单里的人和群；owner = 只能发给主人
```

[src/core/config/shape/defaults.ts:341](../src/core/config/shape/defaults.ts#L341)

```ts
/** 用 U 覆盖 T 上的同名字段。 */
```

[src/core/config/shape/defaults.ts:344](../src/core/config/shape/defaults.ts#L344)

```ts
/** 群聊策略：DEFAULTS 的形状 + normalize 派生/兼容的字段。 */
```

[src/core/config/shape/defaults.ts:349](../src/core/config/shape/defaults.ts#L349)

```ts
/** 旧版的对外静默窗口（单个字符串），载入时删掉。 */
```

[src/core/config/shape/defaults.ts:353](../src/core/config/shape/defaults.ts#L353)

```ts
/** 心情：旧版的「每天最多提醒几次」已退场，只在老配置里出现。 */
```

[src/core/config/shape/defaults.ts:356](../src/core/config/shape/defaults.ts#L356)

```ts
/** 聊天行为：everyStep 允许 'auto'，dupSimilarity 是面板可调的阈值。 */
```

[src/core/config/shape/defaults.ts:359](../src/core/config/shape/defaults.ts#L359)

```ts
/** 记忆：向量配置有非枚举的派生字段 mode / modeExplicit。 */
```

[src/core/config/shape/defaults.ts:362](../src/core/config/shape/defaults.ts#L362)

```ts
/** 旧版的单个整理时刻，载入时换成 consolidateTimes。 */
```

[src/core/config/shape/defaults.ts:373](../src/core/config/shape/defaults.ts#L373)

```ts
/** 主人授权修订号：只有落盘的权威配置才带，用来判「换了主人」。 */
```

[src/core/config/shape/outbound-patterns.ts:13](../src/core/config/shape/outbound-patterns.ts#L13)

```ts
// 已原样保存过整套默认值的实例也应跟随新默认；自定义的顺序和规则由用户维护。
```

[src/core/config/shape/schema.ts:236](../src/core/config/shape/schema.ts#L236)

```ts
/** union：成员是字面量，或 { value, label } */
```

[src/core/config/shape/schema.ts:242](../src/core/config/shape/schema.ts#L242)

```ts
/** array：元素 schema */
```

[src/core/config/shape/schema.ts:248](../src/core/config/shape/schema.ts#L248)

```ts
/** object：字段表 */
```

[src/core/config/shape/schema.ts:277](../src/core/config/shape/schema.ts#L277)

```ts
/** object 形态的全部默认值 */
```

[src/core/config/shape/schema.ts:352](../src/core/config/shape/schema.ts#L352)

```ts
// A transform requires complete inputs. Keep a valid partial input editable.
```

[src/core/config/shape/schema.ts:408](../src/core/config/shape/schema.ts#L408)

```ts
// Prefer an already complete branch over one that only accepts a draft.
```

[src/core/config/shape/schema.ts:491](../src/core/config/shape/schema.ts#L491)

```ts
/** 面板表单：object 展开成字段数组 */
```

[src/core/config/state/files.ts:167](../src/core/config/state/files.ts#L167)

```ts
// Never treat existing scoped settings as a fresh installation if the index was removed.
```

[src/core/config/state/files.ts:225](../src/core/config/state/files.ts#L225)

```ts
// Reject invalid paths before recording a transaction for replay.
```

[src/core/config/state/key-pool.ts:1](../src/core/config/state/key-pool.ts#L1)

```ts
// One scheduler per running voice backend. Key material never appears in errors or logs.
```

[src/core/config/state/key-pool.ts:3](../src/core/config/state/key-pool.ts#L3)

```ts
/** 支持「多账号轮换」的云端语音后端。 */
```

[src/core/config/state/key-pool.ts:7](../src/core/config/state/key-pool.ts#L7)

```ts
/** 池子里的一条账号。 */
```

[src/core/config/state/key-pool.ts:11](../src/core/config/state/key-pool.ts#L11)

```ts
/** 只有 http 引擎用：这个账号对应的接口地址。 */
```

[src/core/config/state/key-pool.ts:14](../src/core/config/state/key-pool.ts#L14)

```ts
/** 面板回显用：这个账号有没有填过密钥（回显时 apiKey 会被清空）。 */
```

[src/core/config/state/key-pool.ts:18](../src/core/config/state/key-pool.ts#L18)

```ts
/** 一个后端的账号池。 */
```

[src/core/config/state/key-pool.ts:24](../src/core/config/state/key-pool.ts#L24)

```ts
/** 所有后端的池子；没配的后端就是没有键。 */
```

[src/core/config/state/key-pool.ts:27](../src/core/config/state/key-pool.ts#L27)

```ts
/** 配置文件里可能出现的任意形状（手改过的配置）。 */
```

[src/core/config/state/key-pool.ts:31](../src/core/config/state/key-pool.ts#L31)

```ts
/** 面板传来的账号行（未校验）。 */
```

[src/core/config/state/key-pool.ts:34](../src/core/config/state/key-pool.ts#L34)

```ts
/** 语音服务返回的错误上我们会读这几个字段。 */
```

[src/core/config/state/key-pool.ts:41](../src/core/config/state/key-pool.ts#L41)

```ts
/** 一个 key 的调度状态。 */
```

[src/core/config/state/key-pool.ts:72](../src/core/config/state/key-pool.ts#L72)

```ts
// A blank password means unchanged for this (provider, row ID), never the row at the same index.
```

[src/core/config/state/key-pool.ts:100](../src/core/config/state/key-pool.ts#L100)

```ts
/** 请求的回率信息：状态码、Retry-After、是不是全局共享额度。 */
```

[src/core/config/state/key-pool.ts:112](../src/core/config/state/key-pool.ts#L112)

```ts
/** 一次带 key 的请求；key 为空表示不轮换，直接用后端自己的配置。 */
```

[src/core/config/state/key-pool.ts:119](../src/core/config/state/key-pool.ts#L119)

```ts
// Without additional accounts preserve the original provider's own errors and retry behavior.
```

[src/core/config/state/key-pool.ts:154](../src/core/config/state/key-pool.ts#L154)

```ts
// ambiguous completion, invalid text, permissions or service fault
```

[src/core/config/state/key-pool.ts:159](../src/core/config/state/key-pool.ts#L159)

```ts
// Per-key state owns this cooldown. Do not turn one exhausted account into a provider-wide chain cooldown.
```

[src/core/config/state/normalize.ts:27](../src/core/config/state/normalize.ts#L27)

```ts
// 没有天然上限的数值：只防手滑填出离谱值，不当真限制
```

[src/core/config/state/normalize.ts:34](../src/core/config/state/normalize.ts#L34)

```ts
// 严格校验 'YYYY-MM-DD'（面板手填/配置文件手改都可能乱），非法日期当没填。
```

[src/core/config/state/normalize.ts:50](../src/core/config/state/normalize.ts#L50)

```ts
// 请求体：正常是字符串；手写成对象 / 数组时序列化回去（占位符 {text} / {reqid} 照样能替换）
```

[src/core/config/state/normalize.ts:62](../src/core/config/state/normalize.ts#L62)

```ts
// 合并窗口：审批/选项请求到齐后等多久再推 QQ。范围 1 ~ 60 秒，默认 8（够几条一起到，又不至于太慢）
```

[src/core/config/state/normalize.ts:82](../src/core/config/state/normalize.ts#L82)

```ts
// 几个老字段是从原始配置里直接读的（不经过 deepMerge），先摘出来，免得每处都判一遍
```

[src/core/config/state/normalize.ts:92](../src/core/config/state/normalize.ts#L92)

```ts
// 指令前缀：只认字符串和 null（null = 无前缀），去重、去空串；坏数据落回默认
```

[src/core/config/state/normalize.ts:112](../src/core/config/state/normalize.ts#L112)

```ts
// 等主人回复授权的时长：坏数据一律回 5 分钟；范围夹在 30 秒 ~ 30 分钟（太短来不及看，太长把回合堵死）
```

[src/core/config/state/normalize.ts:115](../src/core/config/state/normalize.ts#L115)

```ts
// 只认绝对路径（Windows 的 D:\\… 或 Linux 的 /…），别的当没填
```

[src/core/config/state/normalize.ts:138](../src/core/config/state/normalize.ts#L138)

```ts
// 发文件：开关、大小上限、额外允许的目录（只认绝对路径；空行忽略）
```

[src/core/config/state/normalize.ts:146](../src/core/config/state/normalize.ts#L146)

```ts
// 浏览器后端开关（老配置没有 browser 段也要补出默认值）
```

[src/core/config/state/normalize.ts:178](../src/core/config/state/normalize.ts#L178)

```ts
// 对外静默窗口：这段内只有主人叫得醒她。两个数字相同（或没写）一律当不启用
```

[src/core/config/state/normalize.ts:198](../src/core/config/state/normalize.ts#L198)

```ts
// 没写 / 非法值跟随全局，不把 'false' 当开
```

[src/core/config/state/normalize.ts:205](../src/core/config/state/normalize.ts#L205)

```ts
// 群聊里的本机工具：默认关；只有明确写了 owner 才开（all 已移除，写 all 也按 off 处理）
```

[src/core/config/state/normalize.ts:230](../src/core/config/state/normalize.ts#L230)

```ts
// Breeze 语音：地址 / 音色 id / 语气说明；Key 不回显（publicConfig 里换成 keySet）
```

[src/core/config/state/normalize.ts:247](../src/core/config/state/normalize.ts#L247)

```ts
// MiniMax 语音：地址 / 音色 id / 模型 / 情绪；Key 不回显（publicConfig 里换成 apiKeySet）
```

[src/core/config/state/normalize.ts:260](../src/core/config/state/normalize.ts#L260)

```ts
// 云端语音识别：provider 只认内置两项和 custom；地址/模型留空时由 asr.js 用预置默认值
```

[src/core/config/state/normalize.ts:271](../src/core/config/state/normalize.ts#L271)

```ts
// 主动贴表情：自己的概率（默认 0.15），不从 autoChance 取值；老配置里存成 null 的按默认算
```

[src/core/config/state/normalize.ts:281](../src/core/config/state/normalize.ts#L281)

```ts
// 起名单独挑的模型：两半都填了才认；填一半 / 脏数据都当没填（回落到聊天模型）
```

[src/core/config/state/normalize.ts:297](../src/core/config/state/normalize.ts#L297)

```ts
// 留空就是 20，上限不封顶
```

[src/core/config/state/normalize.ts:322](../src/core/config/state/normalize.ts#L322)

```ts
// 'auto' = 按本轮有无工具调用来决定（纯对话轮分条发、带工具的轮合并正文）
```

[src/core/config/state/normalize.ts:324](../src/core/config/state/normalize.ts#L324)

```ts
// 近似去重阈值：面板给的是 0–1，配置被手改出界（负数 / >1）时会让「相似度 ≥ 阈值」恒真或恒假，这里收一下。
```

[src/core/config/state/normalize.ts:332](../src/core/config/state/normalize.ts#L332)

```ts
// ACP 标记净化：enabled 默认开（零成本正则）；modelFallback 默认关（要花 token 与延迟）。
```

[src/core/config/state/normalize.ts:342](../src/core/config/state/normalize.ts#L342)

```ts
// 总数护栏：0 表示不限制（直接 recallCount + 联想 assoc.recall）；设了就封顶，防止上下文爆掉
```

[src/core/config/state/normalize.ts:344](../src/core/config/state/normalize.ts#L344)

```ts
// beta 侧新增：召回最低相关度门槛
```

[src/core/config/state/normalize.ts:347](../src/core/config/state/normalize.ts#L347)

```ts
// 遗忘基数：1~365 天。超出范围或非数字回默认 20，不让脏配置把记忆一夜清空。
```

[src/core/config/state/normalize.ts:359](../src/core/config/state/normalize.ts#L359)

```ts
// 老版本的 0 是当时的默认值，不是谁选的：升级后改成留 7 天，以后面板里再选 0 才算数
```

[src/core/config/state/normalize.ts:379](../src/core/config/state/normalize.ts#L379)

```ts
// 记忆压缩：具体的事慢慢淡忘、概括成长期印象（默认开；可以关；多少天以前的细节才参与概括）
```

[src/core/config/state/normalize.ts:421](../src/core/config/state/normalize.ts#L421)

```ts
// 向量联想：建边阈值、每个节点最多几条边、每次召回最多带几条
```

[src/core/config/state/normalize.ts:427](../src/core/config/state/normalize.ts#L427)

```ts
// 跳数：0 = 只建边不联想，1 = A→B，2 = A→B→C。**封顶 3**，再多就是套娃了。
```

[src/core/config/state/normalize.ts:430](../src/core/config/state/normalize.ts#L430)

```ts
// 想起总数护栏：0 = 不额外限制（= 直接 recallCount + 联想 assoc.recall）
```

[src/core/config/state/normalize.ts:432](../src/core/config/state/normalize.ts#L432)

```ts
// 行为驱动的档位升档
```

[src/core/config/state/normalize.ts:438](../src/core/config/state/normalize.ts#L438)

```ts
// 几次联想折算成一天。1 表示联想和直接命中一样重；默认 2 表示联想更轻。
```

[src/core/config/state/normalize.ts:447](../src/core/config/state/normalize.ts#L447)

```ts
// @ 了别人时不算叫她（只挡必回，仍然可以插话）；默认关，保持原行为
```

[src/core/config/state/normalize.ts:449](../src/core/config/state/normalize.ts#L449)

```ts
// 看白名单里别的群：off 关 / private 主人和私聊里的群成员（默认）/ group 群里的成员也行
```

[src/core/config/state/normalize.ts:453](../src/core/config/state/normalize.ts#L453)

```ts
// 旧版用户黑名单始终生效；升级时保留明确配置过的拦截。
```

[src/core/config/state/normalize.ts:505](../src/core/config/state/normalize.ts#L505)

```ts
// 生视频：接口选择 + 三种接口各自的参数
```

[src/core/config/state/normalize.ts:529](../src/core/config/state/normalize.ts#L529)

```ts
// provider：custom = 自己填接口（GET/POST + 自定义参数），minimax = MiniMax H3 Image，其它按 OpenAI 兼容
```

[src/core/config/state/normalize.ts:551](../src/core/config/state/normalize.ts#L551)

```ts
// 允许按 OpenAI 习惯填到 /v1；内部拼接口时只保留一个版本前缀（/v1/images/...）。
```

[src/core/config/state/normalize.ts:625](../src/core/config/state/normalize.ts#L625)

```ts
// 传 null = 删掉这个模块的设置
```

[src/core/config/state/onebot.ts:6](../src/core/config/state/onebot.ts#L6)

```ts
// Module routes can change. Conversation, owner and sticker keys identify the original bot.
```

[src/core/config/state/persist.ts:44](../src/core/config/state/persist.ts#L44)

```ts
// Only the previous authoritative configuration can carry an authorization forward.
```

[src/core/config/state/persist.ts:59](../src/core/config/state/persist.ts#L59)

```ts
/** 当前已发布配置的版本号（本次宿主实例内单调递增；重启后随新 bootId 从头计）。 */
```

[src/core/config/state/persist.ts:68](../src/core/config/state/persist.ts#L68)

```ts
// JSON.stringify 看不到不可枚举的 vector.mode；比较时要把它带上，否则只切本地/在线会被当成没变化。
```

[src/core/config/state/satori-platform.ts:1](../src/core/config/state/satori-platform.ts#L1)

```ts
/** 只用于读取旧版 Satori 配置中的通用平台名。 */
```

[src/core/config/state/secrets.ts:3](../src/core/config/state/secrets.ts#L3)

```ts
// 面板里不回传原文的字段：路径（几层都行）
```

[src/core/config/state/shared.ts:1](../src/core/config/state/shared.ts#L1)

```ts
/** 从磁盘读进来的配置：形状未知，要过一遍 normalize。 */
```

[src/core/llm/catalog.ts:14](../src/core/llm/catalog.ts#L14)

```ts
/* 其他供应商仍可用于对话。 */
```

[src/core/llm/facade.ts:11](../src/core/llm/facade.ts#L11)

```ts
/** 后台问一次模型的函数（host 用 askModel 包出来）。 */
```

[src/core/llm/facade.ts:42](../src/core/llm/facade.ts#L42)

```ts
/** 字数按「看得见的字符」算：代理对（emoji）算一个。 */
```

[src/core/llm/facade.ts:100](../src/core/llm/facade.ts#L100)

```ts
// 模型偶尔会超字数，这里兜一刀，保证契约里的上限是真的
```

[src/core/llm/index.ts:1](../src/core/llm/index.ts#L1)

```ts
// 直接问一次宿主模型（不进会话）：给表情起备注、心情判断、记忆提炼等后台小任务用。
```

[src/core/llm/index.ts:28](../src/core/llm/index.ts#L28)

```ts
// `provider::model` → { at, value }
```

[src/core/llm/index.ts:34](../src/core/llm/index.ts#L34)

```ts
/** 这个模型能看图吗。null = 不知道。 */
```

[src/core/llm/index.ts:52](../src/core/llm/index.ts#L52)

```ts
/** 后台任务可独立指定模型，能力标签取自该模型的宿主元数据。 */
```

[src/core/llm/index.ts:66](../src/core/llm/index.ts#L66)

```ts
// `provider::model` → { at, value }
```

[src/core/llm/index.ts:70](../src/core/llm/index.ts#L70)

```ts
// `provider::model` → { at }
```

[src/core/llm/index.ts:114](../src/core/llm/index.ts#L114)

```ts
// 查不到就当不支持：少传一个参数，总比整轮报错强
```

[src/core/llm/index.ts:120](../src/core/llm/index.ts#L120)

```ts
/** 把想要的档位收敛成这个模型真正支持的；给 '' / 不支持时返回 undefined（= 不传）。 */
```

[src/core/llm/index.ts:146](../src/core/llm/index.ts#L146)

```ts
/** 最近一次模型一个字没写时流里有什么：排查「模型没返回内容」用。 */
```

[src/core/llm/index.ts:180](../src/core/llm/index.ts#L180)

```ts
/** 后台模型调用的参数（图片块交给附件服务后会换成附件块，所以 messages 放宽）。 */
```

[src/core/llm/index.ts:192](../src/core/llm/index.ts#L192)

```ts
/** askModel 的入参。 */
```

[src/core/llm/index.ts:211](../src/core/llm/index.ts#L211)

```ts
// o.model 指定了就用它（后台小任务可以单独挑便宜 / 能看图的模型），否则跟随设置
```

[src/core/llm/index.ts:216](../src/core/llm/index.ts#L216)

```ts
// 图片要先交给 DSH 的附件服务登记成附件块，模型适配层只认附件
```

[src/core/llm/index.ts:240](../src/core/llm/index.ts#L240)

```ts
// 记用量：模块名由调用方给（模块 API 会自动带上自己的 id），没给就算后台任务
```

[src/core/llm/index.ts:255](../src/core/llm/index.ts#L255)

```ts
// 推理模型可能把输出预算全花在思考上，一个字没写：放宽预算再试一次
```

[src/core/llm/index.ts:260](../src/core/llm/index.ts#L260)

```ts
// 能力探测没查到 / 模型临时不认：去掉思考强度再来一次
```

[src/core/llm/usage/day.ts:5](../src/core/llm/usage/day.ts#L5)

```ts
/** UTC 毫秒 → 北京时间日期 'YYYY-MM-DD'。 */
```

[src/core/llm/usage/proxy.ts:37](../src/core/llm/usage/proxy.ts#L37)

```ts
/* Session metadata can disappear during disposal. */
```

[src/core/llm/usage/proxy.ts:67](../src/core/llm/usage/proxy.ts#L67)

```ts
/* A provider may return plain text. */
```

[src/core/llm/usage/usage.ts:36](../src/core/llm/usage/usage.ts#L36)

```ts
/** 会话游标：同一轮/同一步的结算互相覆盖，重试算新账。 */
```

[src/core/llm/usage/usage.ts:46](../src/core/llm/usage/usage.ts#L46)

```ts
/** DSH 会话事件里我们会读的字段。 */
```

[src/core/llm/usage/usage.ts:58](../src/core/llm/usage/usage.ts#L58)

```ts
/** 一条 DSH 会话事件。 */
```

[src/core/llm/usage/usage.ts:77](../src/core/llm/usage/usage.ts#L77)

```ts
// 名字前缀猜归属（bili_watch → bili）；前缀不是模块 id 的，再看这两张表
```

[src/core/llm/usage/usage.ts:82](../src/core/llm/usage/usage.ts#L82)

```ts
// 工具名 → 模块 id：只收「前缀猜不出来」和「前缀会猜错」的，其余走前缀
```

[src/core/llm/usage/usage.ts:122](../src/core/llm/usage/usage.ts#L122)

```ts
// 之前那版归置时写进文件的，统一收回来
```

[src/core/llm/usage/usage.ts:125](../src/core/llm/usage/usage.ts#L125)

```ts
/** 一行记录该归到哪个模块名下（兼容旧标签；认不出的一律「其他后台任务」）。 */
```

[src/core/llm/usage/usage.ts:247](../src/core/llm/usage/usage.ts#L247)

```ts
// Only numeric accounting metadata is persisted, never event messages or headers.
```

[src/core/llm/wordpiece.ts:1](../src/core/llm/wordpiece.ts#L1)

```ts
/** BERT WordPiece 分词：中文基本一字一个 token，英文按词再拆子词。 */
```

[src/core/message/element/element.ts:18](../src/core/message/element/element.ts#L18)

```ts
/** h 本体：既能当函数用，也带一批快捷构造。 */
```

[src/core/message/element/element.ts:68](../src/core/message/element/element.ts#L68)

```ts
// ── 规范化与选择 ────────────────────────────────────────────────────
```

[src/core/message/element/element.ts:70](../src/core/message/element/element.ts#L70)

```ts
/** 统一成数组，并把相邻文本合并、空文本丢掉。 */
```

[src/core/message/element/element.ts:98](../src/core/message/element/element.ts#L98)

```ts
/** 按类型名或断言挑元素，递归进子节点。 */
```

[src/core/message/element/element.ts:112](../src/core/message/element/element.ts#L112)

```ts
/** 纯文本（把所有 text 节点拼起来）。 */
```

[src/core/message/element/element.ts:117](../src/core/message/element/element.ts#L117)

```ts
// ── 按平台能力降级 ──────────────────────────────────────────────────
```

[src/core/message/element/element.ts:119](../src/core/message/element/element.ts#L119)

```ts
/** 需要平台支持的媒体类型 → 能力名。text / at / face 不用查表，永远能降级成文字。 */
```

[src/core/message/element/element.ts:154](../src/core/message/element/element.ts#L154)

```ts
// `@` 与表情是「平台原生有就发原生的」：能发 @ 就别降成纯文本，否则 @ 会变成一句没人看得懂的字
```

[src/core/message/element/encoder.ts:3](../src/core/message/element/encoder.ts#L3)

```ts
/** One encoder per send. The adapter owns its buffer, element handlers and flush boundaries. */
```

[src/core/message/element/parse.ts:43](../src/core/message/element/parse.ts#L43)

```ts
/** Source boundaries for top-level message envelopes. Forwarded messages remain ordinary content. */
```

[src/core/message/element/voice-element.ts:9](../src/core/message/element/voice-element.ts#L9)

```ts
/** 文字 → 音频地址（本地绝对路径或 URL）。 */
```

[src/core/message/element/voice-element.ts:14](../src/core/message/element/voice-element.ts#L14)

```ts
/** 粗筛：一段文本里有没有可能需要合成的 voice 块。 */
```

[src/core/message/element/voice-element.ts:67](../src/core/message/element/voice-element.ts#L67)

```ts
/** 已经是元素树时用这个判断要不要走合成（省一次无意义的遍历）。 */
```

[src/core/message/media/img.ts:1](../src/core/message/media/img.ts#L1)

```ts
// 图片小工具：找 ffmpeg、把图缩小（生图的结果要回传给模型时用，太大的图不能直接塞进上下文）。
```

[src/core/message/media/img.ts:20](../src/core/message/media/img.ts#L20)

```ts
/** 依次从插件和 DSH 的 app.asar 加载 sharp，找不到时返回 null。 */
```

[src/core/message/media/img.ts:41](../src/core/message/media/img.ts#L41)

```ts
/** 用 sharp 缩图（输出 JPEG）；sharp 不可用或出错返回 null，不抛。 */
```

[src/core/message/media/img.ts:56](../src/core/message/media/img.ts#L56)

```ts
/** 用 ffmpeg 通过管道缩图并输出 JPEG，失败时返回 null。 */
```

[src/core/message/media/img.ts:98](../src/core/message/media/img.ts#L98)

```ts
// 没装 ffmpeg 时用 DSH 自带的 sharp（libvips），用户不必额外安装
```

[src/core/message/media/img.ts:114](../src/core/message/media/img.ts#L114)

```ts
// 登记过的附件块不再携带原始 base64。
```

[src/core/message/media/inspect.ts:8](../src/core/message/media/inspect.ts#L8)

```ts
/** 偷表情的尺寸兜底（拿到字节、宽高之后再判）。 */
```

[src/core/message/media/inspect.ts:12](../src/core/message/media/inspect.ts#L12)

```ts
// 读不出尺寸就只看体积
```

[src/core/message/media/inspect.ts:18](../src/core/message/media/inspect.ts#L18)

```ts
/** 从图片字节里读宽高（PNG / GIF / JPEG / WEBP），读不出返回 0。 */
```

[src/core/message/media/inspect.ts:49](../src/core/message/media/inspect.ts#L49)

```ts
/** GIF 有几帧：数图形控制扩展块，够判断是不是动图。 */
```

[src/core/message/media/media.ts:1](../src/core/message/media/media.ts#L1)

```ts
// 面向模块的媒体读取：返回字节，不暴露全局数据目录或素材文件路径。
```

[src/core/message/media/wav.ts:1](../src/core/message/media/wav.ts#L1)

```ts
// WAV 小工具：把任意 PCM16 WAV 转成 DSH 语音识别要的 16kHz 单声道 PCM16 WAV。纯函数。
```

[src/core/message/media/wav.ts:41](../src/core/message/media/wav.ts#L41)

```ts
/** 混成单声道并线性重采样到 target Hz。 */
```

[src/core/message/satori/satori.ts:8](../src/core/message/satori/satori.ts#L8)

```ts
/** 内部类型 → Satori 标签名 */
```

[src/core/message/satori/satori.ts:21](../src/core/message/satori/satori.ts#L21)

```ts
/** Satori 标签名 → 内部类型 */
```

[src/core/message/satori/satori.ts:27](../src/core/message/satori/satori.ts#L27)

```ts
/** 属性改名：内部叫 url，Satori 叫 src。 */
```

[src/core/message/satori/satori.ts:51](../src/core/message/satori/satori.ts#L51)

```ts
/** 元素树 → Satori 消息正文（不带外壳）。发消息时 `content` 要的就是这一段。 */
```

[src/core/message/satori/satori.ts:56](../src/core/message/satori/satori.ts#L56)

```ts
/** 元素树 → Satori 片段（带 <message> 外壳，事件里那种整段消息）。 */
```

[src/core/message/satori/satori.ts:63](../src/core/message/satori/satori.ts#L63)

```ts
// 外层 <message> 是协议外壳，不是内容；里面的 <message forward> 才当转发处理
```

[src/core/module/context/application.ts:11](../src/core/module/context/application.ts#L11)

```ts
/** Cordis owns dependency activation. Actual service access still uses the plugin's host facade. */
```

[src/core/module/context/http-client.ts:1](../src/core/module/context/http-client.ts#L1)

```ts
/** The caller's transport owns proxy selection, access policy and request lifetime. */
```

[src/core/module/context/http-client.ts:38](../src/core/module/context/http-client.ts#L38)

```ts
/* A plain text response stays text. */
```

[src/core/module/context/plugin-context.ts:12](../src/core/module/context/plugin-context.ts#L12)

```ts
// 模块拿到的 ctx：只有 v2 能力，没有 v1 的 setup(api) 字段。
```

[src/core/module/context/plugin-context.ts:48](../src/core/module/context/plugin-context.ts#L48)

```ts
/** 内核内部的注册器；插件作者看不到这个对象，只看到它投出来的 ctx。 */
```

[src/core/module/context/plugin-context.ts:131](../src/core/module/context/plugin-context.ts#L131)

```ts
// 本插件自己的配置：live 视图，面板存完立刻读到新值
```

[src/core/module/context/plugin-context.ts:304](../src/core/module/context/plugin-context.ts#L304)

```ts
// on('dispose') 归到卸载队列，其它事件照旧
```

[src/core/module/context/plugin-context.ts:343](../src/core/module/context/plugin-context.ts#L343)

```ts
// S5：管线三段。注册即绑定到本模块的卸载队列——模块关了，中间件/指令一起没。
```

[src/core/module/context/plugin-context.ts:498](../src/core/module/context/plugin-context.ts#L498)

```ts
// 页面注册：先统一进宿主的页面表，侧栏按这份表渲染。
```

[src/core/module/context/plugin-context.ts:528](../src/core/module/context/plugin-context.ts#L528)

```ts
// Lightweight pipeline events may carry identity on their bot rather than on the session.
```

[src/core/module/context/plugin-context.ts:586](../src/core/module/context/plugin-context.ts#L586)

```ts
/** 给 ctx 装上 `platform() / guild() / private()`：每次调用返回一层更窄的视图。 */
```

[src/core/module/context/plugin-context.ts:593](../src/core/module/context/plugin-context.ts#L593)

```ts
// 用属性描述符复制，不走 spread：`root` 是取值器，spread 会把它固化成快照
```

[src/core/module/context/plugin-context.ts:602](../src/core/module/context/plugin-context.ts#L602)

```ts
// 指令：过滤交给管线。不匹配时这条消息不算指令，会继续往下走到中间件与模型。
```

[src/core/module/context/plugin-context.ts:711](../src/core/module/context/plugin-context.ts#L711)

```ts
// 已安装的旧版本仍按原有投递规则发送。
```

[src/core/module/context/plugin-context.ts:845](../src/core/module/context/plugin-context.ts#L845)

```ts
/** 按签名把参数原文切开：text 类型吃掉剩下全部，其它按空白切；number 转数字。 */
```

[src/core/module/context/runtime.ts:6](../src/core/module/context/runtime.ts#L6)

```ts
// Cordis rc.3 ships extensionless declarations which NodeNext cannot follow.
```

[src/core/module/context/scope.ts:1](../src/core/module/context/scope.ts#L1)

```ts
/** One plugin instance, including all of its platform and session views. */
```

[src/core/module/governance.ts:1](../src/core/module/governance.ts#L1)

```ts
// 模块调用的出站治理：谁在替哪个模块说话、能不能发、发出去算不算数。
```

[src/core/module/governance.ts:16](../src/core/module/governance.ts#L16)

```ts
/** 取宿主注入的出站服务；没有或者面不对就当没注入。 */
```

[src/core/module/governance.ts:22](../src/core/module/governance.ts#L22)

```ts
/** 模块包装层用的日志口（core.logger 由宿主注入；没有就静默）。 */
```

[src/core/module/governance.ts:48](../src/core/module/governance.ts#L48)

```ts
// 模块快捷发送没有排队执行器：broker 档也不排进账本，直接按判定结果走
```

[src/core/module/governance.ts:52](../src/core/module/governance.ts#L52)

```ts
// defer 只会在 broker 档出现，没有排队执行器时按 deny 处理（宁可不发，也不越过预算）
```

[src/core/module/governance.ts:62](../src/core/module/governance.ts#L62)

```ts
/** 结算一次模块发送的预占：发出去记 sent，没发出去 / 抛错记 failed（退款口径交给策略源自定）。 */
```

[src/core/module/governance.ts:96](../src/core/module/governance.ts#L96)

```ts
// broker 档无可审文本（图片/文件/语音/消息段）发主人私聊：识别不了就直发，不进门闸
```

[src/core/module/governance.ts:103](../src/core/module/governance.ts#L103)

```ts
// broker 档的纯文本私聊主人：交给宿主代发（引擎决断 + 宿主投递 + 会话记录）
```

[src/core/module/governance.ts:239](../src/core/module/governance.ts#L239)

```ts
// sendText(chatId, text, replyId, missed, userId, opts)
```

[src/core/module/governance.ts:246](../src/core/module/governance.ts#L246)

```ts
// sendSegments(chatId, segments, note, opts)
```

[src/core/module/governance.ts:253](../src/core/module/governance.ts#L253)

```ts
// sendImage(chatId, src, replyId, userId, opts)
```

[src/core/module/governance.ts:260](../src/core/module/governance.ts#L260)

```ts
// sendFile(chatId, file, name)
```

[src/core/module/governance.ts:263](../src/core/module/governance.ts#L263)

```ts
// sendVoiceFile(chatId, file, note)
```

[src/core/module/governance.ts:266](../src/core/module/governance.ts#L266)

```ts
// deliver(chatId, text, opts)：第三个参数是 b，不能丢掉 voice / enginePolicy 等发送选项
```

[src/core/module/governance.ts:298](../src/core/module/governance.ts#L298)

```ts
// 发送类入口走治理：拦下返回 null，放行才真的调 hub（旧真值语义不变）
```

[src/core/module/governance.ts:325](../src/core/module/governance.ts#L325)

```ts
// 摸原型拿回原始 hub 的路也堵死（三审）
```

[src/core/module/kernel/api.ts:11](../src/core/module/kernel/api.ts#L11)

```ts
// 内核给插件包的内部句柄：归属、停止、权限都在这里收口；插件看到的是 v2 的 ctx 视图。
```

[src/core/module/kernel/api.ts:30](../src/core/module/kernel/api.ts#L30)

```ts
/** 系统回合选项。 */
```

[src/core/module/kernel/api.ts:139](../src/core/module/kernel/api.ts#L139)

```ts
// 兼容在同步收尾里恢复设置的模块；迟到的回调和旧实例不能再写。
```

[src/core/module/kernel/api.ts:178](../src/core/module/kernel/api.ts#L178)

```ts
// 已发布的面板插件使用 baseDir/dist 定位静态资源。
```

[src/core/module/kernel/api.ts:190](../src/core/module/kernel/api.ts#L190)

```ts
// 模块自己的文件夹（读自己带的数据文件用这个；import.meta.url 指向的是加载快照）
```

[src/core/module/kernel/api.ts:196](../src/core/module/kernel/api.ts#L196)

```ts
// ---- 配置 ----
```

[src/core/module/kernel/api.ts:209](../src/core/module/kernel/api.ts#L209)

```ts
// ---- 别的模块和插件内部 ----
```

[src/core/module/kernel/api.ts:215](../src/core/module/kernel/api.ts#L215)

```ts
// ---- 往插件里加东西 ----
```

[src/core/module/kernel/api.ts:219](../src/core/module/kernel/api.ts#L219)

```ts
// 各次注册独立，两个实例共用同一工厂时可以分别卸载。
```

[src/core/module/kernel/api.ts:233](../src/core/module/kernel/api.ts#L233)

```ts
// 每次触发都按当时的当前人格固定（不沿用加载时的上下文）：这一趟写的记忆、流水、会话都归这个人格
```

[src/core/module/kernel/api.ts:259](../src/core/module/kernel/api.ts#L259)

```ts
// module: id —— 这次模型调用的用量记到哪个模块名下（面板「概览」的 token 明细）
```

[src/core/module/kernel/catalog.ts:94](../src/core/module/kernel/catalog.ts#L94)

```ts
// 'builtin' | 'user' | null
```

[src/core/module/kernel/catalog.ts:188](../src/core/module/kernel/catalog.ts#L188)

```ts
// 有定义/有安装记录但没在跑（被关、被替换、等待加载）
```

[src/core/module/kernel/catalog.ts:189](../src/core/module/kernel/catalog.ts#L189)

```ts
// 只有扫描缓存残影，定义还没拿到
```

[src/core/module/kernel/catalog.ts:196](../src/core/module/kernel/catalog.ts#L196)

```ts
// 首屏只读已加载的声明，打开面板时再解析文件。
```

[src/core/module/kernel/catalog.ts:204](../src/core/module/kernel/catalog.ts#L204)

```ts
// 'builtin' | 'user' | null
```

[src/core/module/kernel/catalog.ts:207](../src/core/module/kernel/catalog.ts#L207)

```ts
// ready | error | disabled | stopped | unloaded
```

[src/core/module/kernel/contributions.ts:13](../src/core/module/kernel/contributions.ts#L13)

```ts
// 工厂可按会话返回不同工具；记录实际提供过的名字，卸载实例时自动释放。
```

[src/core/module/kernel/create.ts:16](../src/core/module/kernel/create.ts#L16)

```ts
// 宿主把 h 挂到全局：插件里直接写 `h('text', { content })`，不用 import。
```

[src/core/module/kernel/create.ts:27](../src/core/module/kernel/create.ts#L27)

```ts
/** 额外实例名；不写就是主实例（注册表键等于模块 id）。 */
```

[src/core/module/kernel/create.ts:64](../src/core/module/kernel/create.ts#L64)

```ts
// id → 运行中的模块（见 start）
```

[src/core/module/kernel/create.ts:65](../src/core/module/kernel/create.ts#L65)

```ts
// id → { message, at }  启动失败 / 加载失败
```

[src/core/module/kernel/create.ts:67](../src/core/module/kernel/create.ts#L67)

```ts
// 完整路径 → { id, path, name, icon, order }
```

[src/core/module/kernel/create.ts:98](../src/core/module/kernel/create.ts#L98)

```ts
// 注册表键 → JSON(config)
```

[src/core/module/kernel/create.ts:123](../src/core/module/kernel/create.ts#L123)

```ts
// 实例配置和插件设置放在一起（ext.<id>.instances），不是 modules.<id>（那个只管启停）
```

[src/core/module/kernel/create.ts:142](../src/core/module/kernel/create.ts#L142)

```ts
/** 某个模块现在有没有实例在跑（主实例或任意额外实例）。 */
```

[src/core/module/kernel/create.ts:196](../src/core/module/kernel/create.ts#L196)

```ts
/** 插件在面板侧栏注册的页面：路径唯一，模块卸载一起撤。 */
```

[src/core/module/kernel/create.ts:231](../src/core/module/kernel/create.ts#L231)

```ts
/** key 是注册表键（主实例 = 模块 id，额外实例 = `id@名字`）。 */
```

[src/core/module/kernel/create.ts:242](../src/core/module/kernel/create.ts#L242)

```ts
/** 按模块 id 取导出：主实例优先，没有再取第一个额外实例。 */
```

[src/core/module/kernel/create.ts:250](../src/core/module/kernel/create.ts#L250)

```ts
// 卸载接口保持同步；模块自己的同步 / 异步收尾失败只记日志。
```

[src/core/module/kernel/create.ts:262](../src/core/module/kernel/create.ts#L262)

```ts
// ---------- 启动 / 停止 ----------
```

[src/core/module/kernel/create.ts:300](../src/core/module/kernel/create.ts#L300)

```ts
// 新实例：会话里的工具要在下一轮重挂
```

[src/core/module/kernel/create.ts:307](../src/core/module/kernel/create.ts#L307)

```ts
// 插件只写 apply(ctx, config)：ctx 是 v2 能力面，config 是本插件的配置。
```

[src/core/module/kernel/create.ts:334](../src/core/module/kernel/create.ts#L334)

```ts
// 新实例进了注册表：导航摘要可能变（新增/替换）
```

[src/core/module/kernel/create.ts:342](../src/core/module/kernel/create.ts#L342)

```ts
// 启动失败也进导航（availability=error）
```

[src/core/module/kernel/create.ts:363](../src/core/module/kernel/create.ts#L363)

```ts
/** 停一个实例（key 是注册表键）。 */
```

[src/core/module/kernel/create.ts:369](../src/core/module/kernel/create.ts#L369)

```ts
// 停止或替换也使会话工具缓存失效
```

[src/core/module/kernel/create.ts:370](../src/core/module/kernel/create.ts#L370)

```ts
// 模块停了/被替换：导航摘要可能变
```

[src/core/module/kernel/create.ts:387](../src/core/module/kernel/create.ts#L387)

```ts
/** 停掉一个模块的全部实例（主实例 + 额外实例）。 */
```

[src/core/module/kernel/create.ts:417](../src/core/module/kernel/create.ts#L417)

```ts
// 加载失败也进导航（availability=error）
```

[src/core/module/kernel/create.ts:424](../src/core/module/kernel/create.ts#L424)

```ts
// 替换内置模块：记下替换时内置模块的版本，以后内置的更新了提醒一声
```

[src/core/module/kernel/create.ts:433](../src/core/module/kernel/create.ts#L433)

```ts
// setConfig 可能同步触发安全模式或关闭模块，再确认一次才执行 apply。
```

[src/core/module/kernel/create.ts:439](../src/core/module/kernel/create.ts#L439)

```ts
/** 这个 id 现在该跑哪个版本：'user' | 'builtin' | null（关着）。 */
```

[src/core/module/kernel/create.ts:450](../src/core/module/kernel/create.ts#L450)

```ts
/** 插件加载时：内置模块同步启动（被替换 / 关掉的跳过），自己写的随后异步加载。 */
```

[src/core/module/kernel/create.ts:479](../src/core/module/kernel/create.ts#L479)

```ts
// 快照目录是我们自己写的，别自己触发自己
```

[src/core/module/kernel/create.ts:485](../src/core/module/kernel/create.ts#L485)

```ts
// Linux 上 fs.watch 不支持 recursive：退回老办法，别让热重载整个失效
```

[src/core/module/kernel/create.ts:495](../src/core/module/kernel/create.ts#L495)

```ts
/** 按配置和文件夹的现状，把该开的开、该关的关、改过的重新加载。 */
```

[src/core/module/kernel/create.ts:563](../src/core/module/kernel/create.ts#L563)

```ts
// 自己写的：没跑、换了文件、改过 → (重新)加载
```

[src/core/module/kernel/create.ts:571](../src/core/module/kernel/create.ts#L571)

```ts
// 代码变了：主实例和所有额外实例一起换代，别让实例继续跑旧代码
```

[src/core/module/kernel/create.ts:578](../src/core/module/kernel/create.ts#L578)

```ts
// import 期间被停止或改了配置时，由下一次检查决定是否启动。
```

[src/core/module/kernel/create.ts:584](../src/core/module/kernel/create.ts#L584)

```ts
// 替换版加载失败：先用回内置的，免得这项功能直接没了
```

[src/core/module/kernel/create.ts:592](../src/core/module/kernel/create.ts#L592)

```ts
/* 安装的模块被删了：导航摘要要变 */
```

[src/core/module/kernel/create.ts:595](../src/core/module/kernel/create.ts#L595)

```ts
/** 清掉某个模块所有实例的「上次配置」记录（重载 / 卸载时用）。 */
```

[src/core/module/kernel/create.ts:615](../src/core/module/kernel/create.ts#L615)

```ts
// 1) 配置里已经没有的实例：停掉
```

[src/core/module/kernel/create.ts:625](../src/core/module/kernel/create.ts#L625)

```ts
// 2) 该有的实例：没跑 / 配置改过（含代码重载后 instanceSeen 被清空）→ 启动
```

[src/core/module/kernel/create.ts:641](../src/core/module/kernel/create.ts#L641)

```ts
// startUser 在「配置里已经没有这个实例」时会直接返回 null，这里不当作失败
```

[src/core/module/kernel/create.ts:670](../src/core/module/kernel/create.ts#L670)

```ts
/** 强制重新加载一个模块（面板「重新加载」）。 */
```

[src/core/module/kernel/create.ts:737](../src/core/module/kernel/create.ts#L737)

```ts
/** 内置模块里没在跑的（关掉的、被替换的）。 */
```

[src/core/module/kernel/create.ts:759](../src/core/module/kernel/create.ts#L759)

```ts
/** file 是不是在 root 目录里面（root 自己不算；越过 root 的 ../ 一律不算）。 */
```

[src/core/module/kernel/create.ts:792](../src/core/module/kernel/create.ts#L792)

```ts
/** 删除用户模块：先停掉，再把源码和本地改动归档到 modules/.trash；默认保留数据和设置，purge 才清掉。 */
```

[src/core/module/kernel/create.ts:796](../src/core/module/kernel/create.ts#L796)

```ts
// 单文件插件：modules/<id>.mjs。归档方式和文件夹模块一样，只是搬的是一个文件。
```

[src/core/module/kernel/create.ts:922](../src/core/module/kernel/create.ts#L922)

```ts
// 对外按模块 id 停 —— 一起停掉它的额外实例
```

[src/core/module/kernel/create.ts:935](../src/core/module/kernel/create.ts#L935)

```ts
/** 某个模块正在跑的额外实例名（面板/调试用）。 */
```

[src/core/module/kernel/create.ts:938](../src/core/module/kernel/create.ts#L938)

```ts
// 面板首屏提速：导航摘要（纯内存）与导航版本号（安装/启停/失败/重载时递增）
```

[src/core/module/kernel/create.ts:941](../src/core/module/kernel/create.ts#L941)

```ts
// 插件核心自己听事件（不属于任何模块，不会被撤掉）
```

[src/core/module/kernel/docs.ts:1](../src/core/module/kernel/docs.ts#L1)

```ts
// 给写模块的人的两份文件：接口说明（API.md）与类型提示（aurabot.d.ts），每次启动覆盖成当前版本。
```

[src/core/module/kernel/docs.ts:13](../src/core/module/kernel/docs.ts#L13)

```ts
/** 接口说明和类型提示放进 modules/（插件的东西，每次启动都覆盖成当前版本）。 */
```

[src/core/module/kernel/docs.ts:22](../src/core/module/kernel/docs.ts#L22)

```ts
// Resolve beside the installed SDK so VSCode also finds its dependencies.
```

[src/core/module/kernel/service-health.ts:48](../src/core/module/kernel/service-health.ts#L48)

```ts
// Only an explicitly local, synchronous preflight may run without user interaction.
```

[src/core/module/kernel/service-health.ts:72](../src/core/module/kernel/service-health.ts#L72)

```ts
// Capture instance, configuration and call order before starting the operation.
```

[src/core/module/kernel/util.ts:1](../src/core/module/kernel/util.ts#L1)

```ts
// 模块内核的通用小工具：延迟代理与深合并。
```

[src/core/module/loader.ts:1](../src/core/module/loader.ts#L1)

```ts
// 插件发现、清单及入口契约。
```

[src/core/module/loader.ts:13](../src/core/module/loader.ts#L13)

```ts
/** 扩展接口版本。v2 起不再兼容 v1 的 api 对象。 */
```

[src/core/module/loader.ts:17](../src/core/module/loader.ts#L17)

```ts
/** 模块清单：内置模块的 def，或 package.json.aurabot 读出来的东西。 */
```

[src/core/module/loader.ts:26](../src/core/module/loader.ts#L26)

```ts
/** 插件类型：`plugin` 普通插件 / `adapter` 适配器插件。 */
```

[src/core/module/loader.ts:29](../src/core/module/loader.ts#L29)

```ts
/** 允许多份配置；适配器默认 true。 */
```

[src/core/module/loader.ts:41](../src/core/module/loader.ts#L41)

```ts
/** 运行中的一个模块实例。 */
```

[src/core/module/loader.ts:43](../src/core/module/loader.ts#L43)

```ts
/** 注册表键。主实例等于模块 id；额外实例是 `id@实例名`，这样老接口、老配置路径都不用动。 */
```

[src/core/module/loader.ts:45](../src/core/module/loader.ts#L45)

```ts
/** 模块 id。同一份插件的所有实例共用一个 moduleId。 */
```

[src/core/module/loader.ts:47](../src/core/module/loader.ts#L47)

```ts
/** 额外实例名；主实例没有这个字段。 */
```

[src/core/module/loader.ts:55](../src/core/module/loader.ts#L55)

```ts
/** 每轮回复前由模块追加的上下文片段。 */
```

[src/core/module/loader.ts:57](../src/core/module/loader.ts#L57)

```ts
/** 追加到系统提示的规则行。 */
```

[src/core/module/loader.ts:62](../src/core/module/loader.ts#L62)

```ts
/** 用户模块的文件夹。 */
```

[src/core/module/loader.ts:64](../src/core/module/loader.ts#L64)

```ts
/** 停止过程中：启动流程看到就别再往下走。 */
```

[src/core/module/loader.ts:67](../src/core/module/loader.ts#L67)

```ts
/** 正在清理：清理过程中重复触发要跳过。 */
```

[src/core/module/loader.ts:69](../src/core/module/loader.ts#L69)

```ts
/** 用户模块起不来时回落成内置的。 */
```

[src/core/module/loader.ts:71](../src/core/module/loader.ts#L71)

```ts
/** 替换内置模块时记下的内置版本。 */
```

[src/core/module/loader.ts:75](../src/core/module/loader.ts#L75)

```ts
/** 启动失败 / 加载失败。 */
```

[src/core/module/loader.ts:78](../src/core/module/loader.ts#L78)

```ts
/** 磁盘上扫到的用户模块。 */
```

[src/core/module/loader.ts:81](../src/core/module/loader.ts#L81)

```ts
// 插件根（发布态是 lib/）
```

[src/core/module/loader.ts:82](../src/core/module/loader.ts#L82)

```ts
// 插件与适配器包（发布态是 lib/packages/）
```

[src/core/module/loader.ts:84](../src/core/module/loader.ts#L84)

```ts
/** 内置模块目录（社区安装时判断会不会替换内置用）。 */
```

[src/core/module/loader.ts:87](../src/core/module/loader.ts#L87)

```ts
// 平铺 id 或 owner/name（带 scope 安装）
```

[src/core/module/loader.ts:91](../src/core/module/loader.ts#L91)

```ts
// 文档与类型声明放在 sdk/ 下：内置模块目录只留实现，用户目录仍拿平铺文件名。
```

[src/core/module/loader.ts:96](../src/core/module/loader.ts#L96)

```ts
/** id → 安装目录：平铺的在 modules/<id>，带 scope 的在 modules/<owner>/<name>。 */
```

[src/core/module/loader.ts:107](../src/core/module/loader.ts#L107)

```ts
/** 额外实例的注册表键。模块 id 不含 `@`（ID_RE 管着），所以不会歧义。 */
```

[src/core/module/loader.ts:109](../src/core/module/loader.ts#L109)

```ts
/** 实例名：小写字母数字开头，允许字母数字、`-`、`_`，最长 40。 */
```

[src/core/module/loader.ts:112](../src/core/module/loader.ts#L112)

```ts
// 加载自己写的模块时跳过的目录：依赖、加载快照、版本库
```

[src/core/module/loader.ts:116](../src/core/module/loader.ts#L116)

```ts
/** 模块文件夹里所有文件（含子目录，不含依赖和快照）。 */
```

[src/core/module/loader.ts:128](../src/core/module/loader.ts#L128)

```ts
/** 模块的「版本戳」：任何文件改了、加了、删了都会变。 */
```

[src/core/module/loader.ts:139](../src/core/module/loader.ts#L139)

```ts
/** 单个模块的版本戳：单文件插件只看它自己那一个文件，别被隔壁模块的改动带着重载。 */
```

[src/core/module/loader.ts:147](../src/core/module/loader.ts#L147)

```ts
// 入口：package.json 的 main 优先，其次 index.mjs / index.js（见 core/manifest.ts）
```

[src/core/module/loader.ts:179](../src/core/module/loader.ts#L179)

```ts
// 自己有清单/入口 → 平铺模块；否则看它是不是 scope 目录（modules/<owner>/<name>）
```

[src/core/module/loader.ts:193](../src/core/module/loader.ts#L193)

```ts
/** 检查模块定义，返回出错原因（没问题返回空串）。 */
```

[src/core/module/loader.ts:198](../src/core/module/loader.ts#L198)

```ts
// 带 scope 的安装目录是 modules/<owner>/<name>，入口里写 <name> 就行
```

[src/core/module/loader.ts:208](../src/core/module/loader.ts#L208)

```ts
/** 具名导出 → 模块定义。name / Config / apply，id 取文件夹名。 */
```

[src/core/module/manifest.ts:13](../src/core/module/manifest.ts#L13)

```ts
/** 对外 ID：平铺模块就是包名，装了 scope 的是 `owner/name` */
```

[src/core/module/manifest.ts:15](../src/core/module/manifest.ts#L15)

```ts
/** 收录地址里的作者 */
```

[src/core/module/manifest.ts:17](../src/core/module/manifest.ts#L17)

```ts
/** 展示名 */
```

[src/core/module/manifest.ts:22](../src/core/module/manifest.ts#L22)

```ts
/** 插件类型：普通插件 `plugin`，适配器插件 `adapter`（市场/面板据此分组）。 */
```

[src/core/module/manifest.ts:25](../src/core/module/manifest.ts#L25)

```ts
/** 允许多份配置。适配器默认允许（同平台多账号），普通插件默认单实例。 */
```

[src/core/module/manifest.ts:34](../src/core/module/manifest.ts#L34)

```ts
/** 面板保存设置后要不要重载这个模块（apply 里的 config 才会是新的）。默认 false。 */
```

[src/core/module/manifest.ts:36](../src/core/module/manifest.ts#L36)

```ts
/** 入口绝对路径；找不到就是 '' */
```

[src/core/module/manifest.ts:50](../src/core/module/manifest.ts#L50)

```ts
/** 默认入口；产物不存在时再回退到源码入口，方便本地还没构建的情况。 */
```

[src/core/module/manifest.ts:76](../src/core/module/manifest.ts#L76)

```ts
/** 模块入口：package.json 的 main 优先，其次 index.mjs / index.js。 */
```

[src/core/module/manifest.ts:85](../src/core/module/manifest.ts#L85)

```ts
// Incremental tsc copies the source manifest alongside the emitted JavaScript.
```

[src/core/module/manifest.ts:98](../src/core/module/manifest.ts#L98)

```ts
/** 宿主只跑 ESM。CommonJS 的入口早点拒绝，别等到 import 时报一句看不懂的错。 */
```

[src/core/module/manifest.ts:153](../src/core/module/manifest.ts#L153)

```ts
// 常见情况：main 指向 lib/index.js，但本地还没构建。给出的是「入口问题」不是「清单问题」。
```

[src/core/module/market/transport.ts:37](../src/core/module/market/transport.ts#L37)

```ts
// ZIP 的摘要来自受信索引。第三方传回的索引必须与 GitHub 返回的 Git blob 摘要一致。
```

[src/core/module/owner-policy.ts:1](../src/core/module/owner-policy.ts#L1)

```ts
// 管理插件复用宿主权限、会话设置和静音存储，确保面板与聊天采用相同规则。
```

[src/core/module/tool-definition.ts:4](../src/core/module/tool-definition.ts#L4)

```ts
/** 作者使用与配置项相同的 Schema 定义工具参数，执行前统一校验并填入默认值。 */
```

[src/core/net/github-download.ts:10](../src/core/net/github-download.ts#L10)

```ts
// 未知标头和签名查询可能带私有凭据，只交给原站。
```

[src/core/net/index.ts:1](../src/core/net/index.ts#L1)

```ts
// 下载图片 / 语音：限大小、限协议、挡掉内网地址（防 SSRF）。也支持 base64:// 和本地文件。
```

[src/core/net/index.ts:10](../src/core/net/index.ts#L10)

```ts
/** 下载 / 取图的可调项。 */
```

[src/core/net/index.ts:13](../src/core/net/index.ts#L13)

```ts
/** 最大字节数，默认 10MB。 */
```

[src/core/net/index.ts:15](../src/core/net/index.ts#L15)

```ts
/** 单跳超时，默认 20 秒。 */
```

[src/core/net/index.ts:17](../src/core/net/index.ts#L17)

```ts
/** 允许读本地路径（QQ 网关和插件同机时给的可能是本地缓存），默认允许。 */
```

[src/core/net/index.ts:19](../src/core/net/index.ts#L19)

```ts
/** 注入 fetch（测试用 / 复用调用方的出口）。 */
```

[src/core/net/index.ts:23](../src/core/net/index.ts#L23)

```ts
/** fetchGuarded 额外允许注入 fetch（测试用）。 */
```

[src/core/net/index.ts:33](../src/core/net/index.ts#L33)

```ts
/** IPv4 地址是不是内网 / 本机 / 保留地址。 */
```

[src/core/net/index.ts:39](../src/core/net/index.ts#L39)

```ts
// 100.64/10 运营商级 NAT
```

[src/core/net/index.ts:40](../src/core/net/index.ts#L40)

```ts
// 链路本地 / 云元数据
```

[src/core/net/index.ts:43](../src/core/net/index.ts#L43)

```ts
// 192.0.0/24、192.0.2/24
```

[src/core/net/index.ts:46](../src/core/net/index.ts#L46)

```ts
// 文档
```

[src/core/net/index.ts:47](../src/core/net/index.ts#L47)

```ts
// 文档
```

[src/core/net/index.ts:48](../src/core/net/index.ts#L48)

```ts
// 组播 / 保留
```

[src/core/net/index.ts:53](../src/core/net/index.ts#L53)

```ts
/** 把 IPv6 文本拆成 8 个 16 位数字；不合法返回 null。 */
```

[src/core/net/index.ts:81](../src/core/net/index.ts#L81)

```ts
// :: 和 ::1
```

[src/core/net/index.ts:84](../src/core/net/index.ts#L84)

```ts
// ::ffff:0:0/96（IPv4-mapped）：按最后 32 位当 IPv4 检查
```

[src/core/net/index.ts:88](../src/core/net/index.ts#L88)

```ts
// ::/96（IPv4-compatible，已废弃、不可全局路由）
```

[src/core/net/index.ts:90](../src/core/net/index.ts#L90)

```ts
// NAT64 64:ff9b::/96、64:ff9b:1::/48：可能映射到内网 IPv4，整段拒绝
```

[src/core/net/index.ts:92](../src/core/net/index.ts#L92)

```ts
// 6to4 2002::/16：内嵌任意 IPv4
```

[src/core/net/index.ts:94](../src/core/net/index.ts#L94)

```ts
// Teredo 2001:0000::/32
```

[src/core/net/index.ts:96](../src/core/net/index.ts#L96)

```ts
// 文档 2001:db8::/32
```

[src/core/net/index.ts:98](../src/core/net/index.ts#L98)

```ts
// ULA fc00::/7
```

[src/core/net/index.ts:100](../src/core/net/index.ts#L100)

```ts
// 链路本地 fe80::/10
```

[src/core/net/index.ts:102](../src/core/net/index.ts#L102)

```ts
// 组播 ff00::/8
```

[src/core/net/index.ts:135](../src/core/net/index.ts#L135)

```ts
/** strict：只要有一个内网地址就拒绝；loose：全部都是内网才拒绝。 */
```

[src/core/net/index.ts:142](../src/core/net/index.ts#L142)

```ts
// Recheck DNS at socket creation and give the connector only public addresses.
```

[src/core/net/index.ts:220](../src/core/net/index.ts#L220)

```ts
/** 把字节数写成「10.3MB」这种人话。错误信息里带上实际大小和上限，模型才知道该怎么补救。 */
```

[src/core/net/index.ts:296](../src/core/net/index.ts#L296)

```ts
// 本地文件：只在调用方明确允许时读（QQ 网关在本机，给的可能是本地缓存路径）
```

[src/core/net/lan-file.ts:20](../src/core/net/lan-file.ts#L20)

```ts
// Only a dedicated static subtree configured by the deployer may be contacted.
```

[src/core/pipeline/index.ts:49](../src/core/pipeline/index.ts#L49)

```ts
/** 某段出错时的回调（中间件失败会被跳过，这里负责让它可见）。 */
```

[src/core/pipeline/index.ts:51](../src/core/pipeline/index.ts#L51)

```ts
/** 权限不够时的委托判定。 */
```

[src/core/pipeline/index.ts:86](../src/core/pipeline/index.ts#L86)

```ts
/** 设置委托判定（宿主装配时注入）。 */
```

[src/core/pipeline/index.ts:91](../src/core/pipeline/index.ts#L91)

```ts
/** 已注册指令（按主名去重）；给了会话就只列它能用的。 */
```

[src/core/pipeline/index.ts:126](../src/core/pipeline/index.ts#L126)

```ts
/** 注册中间件，返回卸载函数。 */
```

[src/core/pipeline/index.ts:157](../src/core/pipeline/index.ts#L157)

```ts
/** 管线末端：交给模型。没注册时视为未消费。 */
```

[src/core/pipeline/index.ts:165](../src/core/pipeline/index.ts#L165)

```ts
/** 当前顺序（调试 / 面板展示用）。 */
```

[src/core/pipeline/index.ts:170](../src/core/pipeline/index.ts#L170)

```ts
/** 拆前缀：返回 { prefix, command, args }，没有前缀时 prefix 为 null。 */
```

[src/core/pipeline/index.ts:181](../src/core/pipeline/index.ts#L181)

```ts
// 无前缀：第一个词能对上指令才算
```

[src/core/pipeline/index.ts:190](../src/core/pipeline/index.ts#L190)

```ts
// ① 指令段
```

[src/core/pipeline/index.ts:205](../src/core/pipeline/index.ts#L205)

```ts
// ② 中间件段
```

[src/core/pipeline/index.ts:209](../src/core/pipeline/index.ts#L209)

```ts
// ③ 模型段
```

[src/core/pipeline/index.ts:228](../src/core/pipeline/index.ts#L228)

```ts
/** 这段文字会命中哪条指令（不看会话过滤与权限，面板模拟用）。 */
```

[src/core/pipeline/index.ts:236](../src/core/pipeline/index.ts#L236)

```ts
// 带前缀；全角斜杠等同半角
```

[src/core/pipeline/index.ts:244](../src/core/pipeline/index.ts#L244)

```ts
// 无前缀（含「命令消费后要不要继续」的默认口径：只有对得上指令才算）
```

[src/core/pipeline/index.ts:253](../src/core/pipeline/index.ts#L253)

```ts
/** 先按整词找；中文指令名允许后面直接跟参数（「/记住我不吃香菜」）。 */
```

[src/core/pipeline/index.ts:265](../src/core/pipeline/index.ts#L265)

```ts
/** 这条指令存在，且当前会话满足它的作用域过滤器。 */
```

[src/core/pipeline/index.ts:273](../src/core/pipeline/index.ts#L273)

```ts
// 过滤器自己炸了：按「不匹配」处理，别把消息吞掉
```

[src/core/pipeline/index.ts:289](../src/core/pipeline/index.ts#L289)

```ts
// 没调 next() = 这条我处理完了
```

[src/core/pipeline/index.ts:293](../src/core/pipeline/index.ts#L293)

```ts
// 失败隔离：默认跳过这一段，继续往后走
```

[src/core/pipeline/index.ts:309](../src/core/pipeline/index.ts#L309)

```ts
// 报错回调自己炸了不能影响管线
```

[src/core/pipeline/index.ts:334](../src/core/pipeline/index.ts#L334)

```ts
/** 这条消息有没有被发出去过（Session 会累加，测试桩没有就当没发）。 */
```

[src/core/pipeline/index.ts:350](../src/core/pipeline/index.ts#L350)

```ts
/** 拆出第一个词当指令名，剩下的原样当参数（内部空格保留，两端去掉）。 */
```

[src/core/pipeline/prompt.ts:22](../src/core/pipeline/prompt.ts#L22)

```ts
/** Free the adapter's inbound loop while a command awaits the user's next message. */
```

[src/core/pipeline/session.ts:29](../src/core/pipeline/session.ts#L29)

```ts
/** 出站回写的上限：只带最近几条、每条不超 300 字，免得把整段刷屏塞进模型上下文。 */
```

[src/core/pipeline/session.ts:33](../src/core/pipeline/session.ts#L33)

```ts
/** 发出去的内容压成一行文字（元素树取纯文本）。 */
```

[src/core/pipeline/session.ts:137](../src/core/pipeline/session.ts#L137)

```ts
/** 发回当前会话（群发群、私聊发私聊）。可以多次调用，每次都是一条独立消息。 */
```

[src/core/pipeline/session.ts:149](../src/core/pipeline/session.ts#L149)

```ts
/** 主动私聊指定用户，和当前会话在哪儿无关。 */
```

[src/core/pipeline/session.ts:166](../src/core/pipeline/session.ts#L166)

```ts
/** 主动发到指定频道。 */
```

[src/core/pipeline/session.ts:175](../src/core/pipeline/session.ts#L175)

```ts
/** 记一条已发送内容；发失败了不会走到这里（调用方 await 抛错），所以流水里不会有没发出去的话。 */
```

[src/core/pipeline/session.ts:239](../src/core/pipeline/session.ts#L239)

```ts
/** 定时任务等没有真实入站消息的场景，用这个造一个 Session。 */
```

[src/core/runtime/bridge.ts:22](../src/core/runtime/bridge.ts#L22)

```ts
/** 宿主注入的 context：只用到「登记服务 / 取服务」两件事。 */
```

[src/core/runtime/bridge.ts:28](../src/core/runtime/bridge.ts#L28)

```ts
/** 消息中枢里联动要用的两个动作。 */
```

[src/core/runtime/bridge.ts:34](../src/core/runtime/bridge.ts#L34)

```ts
/** 某个模块的运行状态。 */
```

[src/core/runtime/bridge.ts:37](../src/core/runtime/bridge.ts#L37)

```ts
/** 模块管理器里联动要用的部分。 */
```

[src/core/runtime/bridge.ts:42](../src/core/runtime/bridge.ts#L42)

```ts
/** 听事件；参数形状由事件名决定，调用处显式给泛型。 */
```

[src/core/runtime/bridge.ts:46](../src/core/runtime/bridge.ts#L46)

```ts
/** 面板首屏那点状态。 */
```

[src/core/runtime/bridge.ts:53](../src/core/runtime/bridge.ts#L53)

```ts
/** createBridge 的入参。 */
```

[src/core/runtime/bridge.ts:62](../src/core/runtime/bridge.ts#L62)

```ts
/** 模块扩展接口版本号（数字，跟 modules.ts 的 API_VERSION 一致）。 */
```

[src/core/runtime/bridge.ts:67](../src/core/runtime/bridge.ts#L67)

```ts
/** 记下来的事件。 */
```

[src/core/runtime/bridge.ts:70](../src/core/runtime/bridge.ts#L70)

```ts
/** 消息进出时的活动事件（模块 emit 的 'activity'）。 */
```

[src/core/runtime/bridge.ts:80](../src/core/runtime/bridge.ts#L80)

```ts
/** 「让她发一段话」的参数。 */
```

[src/core/runtime/bridge.ts:82](../src/core/runtime/bridge.ts#L82)

```ts
/** 「让她想一想再说」的参数。 */
```

[src/core/runtime/bridge.ts:84](../src/core/runtime/bridge.ts#L84)

```ts
/** 「调某个模块的函数」的参数。 */
```

[src/core/runtime/bridge.ts:86](../src/core/runtime/bridge.ts#L86)

```ts
/** 「取事件」的参数。 */
```

[src/core/runtime/bridge.ts:89](../src/core/runtime/bridge.ts#L89)

```ts
/** 把 unknown 转成「有就给字符串，没有就 undefined」。 */
```

[src/core/runtime/bridge.ts:91](../src/core/runtime/bridge.ts#L91)

```ts
/** 把 unknown 转成字符串。 */
```

[src/core/runtime/bridge.ts:95](../src/core/runtime/bridge.ts#L95)

```ts
// 最近发生的事（收到的消息、她发出去的话、模块发的事件），别的程序轮询用
```

[src/core/runtime/bridge.ts:106](../src/core/runtime/bridge.ts#L106)

```ts
// ---------- 能发给谁 ----------
```

[src/core/runtime/bridge.ts:124](../src/core/runtime/bridge.ts#L124)

```ts
// ---------- 大家共用的几个操作 ----------
```

[src/core/runtime/bridge.ts:135](../src/core/runtime/bridge.ts#L135)

```ts
/** 让她把一段话发出去（会拆条、可以带 <voice> <sticker:名字>）。target 不填 = 发给主人。 */
```

[src/core/runtime/bridge.ts:145](../src/core/runtime/bridge.ts#L145)

```ts
/** 让她自己想一想再说（走她的人格和记忆）。to 填了就把她的回答发过去。 */
```

[src/core/runtime/bridge.ts:155](../src/core/runtime/bridge.ts#L155)

```ts
/** 调某个模块导出的函数：call('memory', 'recall', '香菜')。模块导出了什么看面板「扩展」和 API.md。 */
```

[src/core/runtime/bridge.ts:167](../src/core/runtime/bridge.ts#L167)

```ts
// ---------- 1. 给别的 DSH 插件的服务 ----------
```

[src/core/runtime/bridge.ts:171](../src/core/runtime/bridge.ts#L171)

```ts
/** 拿某个模块导出的东西（同进程，直接是对象本身）。 */
```

[src/core/runtime/bridge.ts:174](../src/core/runtime/bridge.ts#L174)

```ts
/** 听她这边的事件：'message'（收到）、'reply'（她发出去）、模块 emit 的事件……返回取消函数 */
```

[src/core/runtime/bridge.ts:184](../src/core/runtime/bridge.ts#L184)

```ts
// ---------- 2. 给 DSH 别的会话的全局工具 ----------
```

[src/core/runtime/bridge.ts:239](../src/core/runtime/bridge.ts#L239)

```ts
/** 模块用 api.dshTool() 加的工具：允许直接给 defineTool 的参数，也允许给做好的工具。 */
```

[src/core/runtime/bridge.ts:245](../src/core/runtime/bridge.ts#L245)

```ts
// ---------- 3. 给别的程序的 HTTP 接口 ----------
```

[src/core/runtime/bridge.ts:270](../src/core/runtime/bridge.ts#L270)

```ts
// 记事件：收到的消息、她发出去的话
```

[src/core/runtime/bridge.ts:288](../src/core/runtime/bridge.ts#L288)

```ts
/** 面板上给的示例（复制就能用）。 */
```

[src/core/runtime/bridge.ts:295](../src/core/runtime/bridge.ts#L295)

```ts
// 不写进 inject：写了就变成「没装 Aurabot 这个插件就不启动」；用的时候再 ctx.get
```

[src/core/runtime/workspace-move.ts:44](../src/core/runtime/workspace-move.ts#L44)

```ts
/** 现在文件实际在哪（搬过就是新位置）。 */
```

[src/core/runtime/workspace-move.ts:49](../src/core/runtime/workspace-move.ts#L49)

```ts
/** 把工作区搬到 to，原路径 from 留联接。失败时一切恢复原样。 */
```

[src/core/service/observe.ts:1](../src/core/service/observe.ts#L1)

```ts
// Accessors and setup helpers do not establish that a provider can handle a request.
```

[src/core/store/database-binding.ts:3](../src/core/store/database-binding.ts#L3)

```ts
/** Prepare tables once per service instance, including after a live provider switch. */
```

[src/core/store/import-version.ts:24](../src/core/store/import-version.ts#L24)

```ts
// Reset creates an empty version root before normal startup resumes.
```

[src/core/store/import-version.ts:55](../src/core/store/import-version.ts#L55)

```ts
// A concurrent startup may already have published the complete copy.
```

[src/core/store/index.ts:1](../src/core/store/index.ts#L1)

```ts
// 数据目录、JSON 读写（UTF-8 无 BOM、先写临时文件再改名）。
```

[src/core/store/index.ts:14](../src/core/store/index.ts#L14)

```ts
/** 插件所有数据都放这儿：~/.dsh/plugins-data/aurabot/v2/ */
```

[src/core/store/index.ts:19](../src/core/store/index.ts#L19)

```ts
// Some storage clients request a path before the host calls prepareStorage.
```

[src/core/store/index.ts:34](../src/core/store/index.ts#L34)

```ts
// 重试间隔：只有出错才会有这一次等待，正常路径零开销
```

[src/core/store/layout.ts:76](../src/core/store/layout.ts#L76)

```ts
// Move only plugin-owned data. Installation paths and published route IDs are independent.
```

[src/core/store/layout.ts:142](../src/core/store/layout.ts#L142)

```ts
// The lock also serializes startup against configuration backup and recovery.
```

[src/core/store/layout.ts:181](../src/core/store/layout.ts#L181)

```ts
// Tests and older installs can have a message database before their first config save.
```

[src/core/store/layout.ts:195](../src/core/store/layout.ts#L195)

```ts
// Move the configuration last so interrupted migrations retain their proof of ownership.
```

[src/core/store/messages.ts:16](../src/core/store/messages.ts#L16)

```ts
/** One ledger per persona data owner; account and room identity are preserved in each payload. */
```

[src/core/store/messages.ts:22](../src/core/store/messages.ts#L22)

```ts
// Preserve the stable tie-break order of old SQLite rows when allocating shared journal IDs.
```

[src/core/store/messages.ts:114](../src/core/store/messages.ts#L114)

```ts
/** All bot instances sharing a persona must also share its migration and model preparation. */
```

[src/core/store/migrations/sqlite.ts:12](../src/core/store/migrations/sqlite.ts#L12)

```ts
/** Read an old SQLite file once, with one consistent source snapshot and one destination transaction. */
```

[src/core/store/plugin-package.ts:2](../src/core/store/plugin-package.ts#L2)

```ts
// Market source IDs stay stable across an npm scope rename (including installed versions).
```

[src/core/store/plugin-package.ts:25](../src/core/store/plugin-package.ts#L25)

```ts
// Existing split config mappings point to this historical directory during migration.
```

[src/core/store/temp.ts:7](../src/core/store/temp.ts#L7)

```ts
// Separate users and DSH profiles even when the OS gives them the same temporary directory.
```

[src/core/support/log/redact.ts:1](../src/core/support/log/redact.ts#L1)

```ts
// 出站文本和日志脱敏：token、密码、Cookie 一律不能原样出现。
```

[src/core/support/log/redact.ts:4](../src/core/support/log/redact.ts#L4)

```ts
// Authorization: Bearer xxx（先于下面的 key=value，免得只抹掉 "Bearer"）
```

[src/core/support/log/redact.ts:6](../src/core/support/log/redact.ts#L6)

```ts
// key=value / key: value 形式
```

[src/core/support/log/redact.ts:8](../src/core/support/log/redact.ts#L8)

```ts
// Bearer xxx
```

[src/core/support/log/redact.ts:10](../src/core/support/log/redact.ts#L10)

```ts
// OpenAI / 常见 sk- 密钥
```

[src/core/support/log/redact.ts:13](../src/core/support/log/redact.ts#L13)

```ts
// URL 查询参数里的 token
```

[src/core/support/log/redact.ts:17](../src/core/support/log/redact.ts#L17)

```ts
/** 已知的敏感值（比如当前 OneBot token），出现就整段替换。 */
```

[src/core/support/time/clock.ts:11](../src/core/support/time/clock.ts#L11)

```ts
/** `"8:00"` / `"08:00"` → `{ hh, mm, text }`；非法值回退 fallback。 */
```

[src/core/support/time/clock.ts:30](../src/core/support/time/clock.ts#L30)

```ts
/** 安静时段是否包含 now；quietStart === quietEnd 视为不启用。 */
```

[src/core/support/time/clock.ts:41](../src/core/support/time/clock.ts#L41)

```ts
/** 下一个「安静结束」时刻（严格晚于 now）。 */
```

[src/core/support/time/clock.ts:50](../src/core/support/time/clock.ts#L50)

```ts
/** 下一天的起点（安静结束优先；没设安静时段就取次日 00:05）。 */
```

[src/core/support/time/time-window.ts:24](../src/core/support/time/time-window.ts#L24)

```ts
/** 是不是全天窗口（from === to，0:00 与 24:00 等价）。 */
```

[src/core/support/time/time-window.ts:29](../src/core/support/time/time-window.ts#L29)

```ts
/** 小时窗口是否包含 at（只看本地小时，分钟忽略；跨天区间自动绕回）。 */
```

[src/core/support/time/time-window.ts:38](../src/core/support/time/time-window.ts#L38)

```ts
/** 下一个窗口开始时刻（严格晚于 at，本地时区整点）。 */
```

[src/core/support/time/time-window.ts:58](../src/core/support/time/time-window.ts#L58)

```ts
/** 分钟窗口是否包含 minuteOfDay（0–1440；from === to 视为全天）。 */
```

[src/core/support/time/time-window.ts:67](../src/core/support/time/time-window.ts#L67)

```ts
/** 分钟窗口跨度（跨天自动绕回；from === to 为全天 1440 分钟）。 */
```

[src/core/support/util/text.ts:1](../src/core/support/util/text.ts#L1)

```ts
// 文字处理的小工具。
```

[src/core/support/util/text.ts:3](../src/core/support/util/text.ts#L3)

```ts
/** 去掉孤立的代理字符：按 UTF-16 截断会把 emoji 劈成两半，这种字符串发给模型会被整轮 400。 */
```

[src/core/support/util/text.ts:9](../src/core/support/util/text.ts#L9)

```ts
/** 按字符截断，不会切开 emoji。 */
```

[src/core/support/util/text.ts:12](../src/core/support/util/text.ts#L12)

```ts
/** 判断一段文本是不是「只有空白」（null / undefined 也算空白）。 */
```

[src/core/support/util/text.ts:18](../src/core/support/util/text.ts#L18)

```ts
/** 清理提示词内容块里的文字。 */
```

[src/core/support/util/uv-sources.ts:1](../src/core/support/util/uv-sources.ts#L1)

```ts
// uv 的下载源：PyPI 上的 uv 安装包（固定版本，里面带 uv.exe）走国内镜像，最后才试 GitHub。
```

[src/local/index.ts:23](../src/local/index.ts#L23)

```ts
/** 生图脚本的各种返回值统一成 Buffer。 */
```

[src/local/index.ts:38](../src/local/index.ts#L38)

```ts
/** 返回值里取文件路径（tts / 翻唱）。 */
```

[src/local/index.ts:124](../src/local/index.ts#L124)

```ts
/** 只读取脚本的能力声明，不执行生成函数。 */
```

[src/local/index.ts:136](../src/local/index.ts#L136)

```ts
// 生视频比别的慢得多，超时可以在面板单独调
```

[src/local/index.ts:139](../src/local/index.ts#L139)

```ts
// 带上修改时间：脚本改了就重新加载
```

[src/local/index.ts:157](../src/local/index.ts#L157)

```ts
// 传进来的可能是根 logger（只有 child，没有 warn），直接调会把真实错误盖成 TypeError
```

[src/local/index.ts:164](../src/local/index.ts#L164)

```ts
/** 把模板和说明放进 local/（已有的不覆盖）。 */
```

[src/local/index.ts:175](../src/local/index.ts#L175)

```ts
/** 复制给 DSH 的话：让它读说明、改脚本。 */
```

[src/persona/emotions.ts:5](../src/persona/emotions.ts#L5)

```ts
/** 键名格式：小写字母开头，1~24 位，允许数字、下划线与短横线（允许单字母，用户可能就想叫「a」）。 */
```

[src/persona/emotions.ts:25](../src/persona/emotions.ts#L25)

```ts
/** 出厂十项的深拷贝：调用方要改（面板编辑、归一化）时不能污染冻结常量。 */
```

[src/persona/emotions.ts:36](../src/persona/emotions.ts#L36)

```ts
/** 标签：去掉控制字符与多余空白，最多 8 个字（面板一行放得下）。 */
```

[src/persona/emotions.ts:39](../src/persona/emotions.ts#L39)

```ts
// 控制字符、零宽字符与换行会让面板与提示词都变脏
```

[src/persona/emotions.ts:46](../src/persona/emotions.ts#L46)

```ts
/** 图标：最多两个码位（emoji 常带变体选择符），非 emoji 的内容原样截断也不会崩。 */
```

[src/persona/emotions.ts:51](../src/persona/emotions.ts#L51)

```ts
/** 没配图标时的兜底。 */
```

[src/persona/emotions.ts:72](../src/persona/emotions.ts#L72)

```ts
// 新加的项没写倾向时给「中性偏弱」，不至于让提示词的强弱措辞变成空
```

[src/persona/emotions.ts:81](../src/persona/emotions.ts#L81)

```ts
/** 键集合：给「这个键还认不认」这类判断用。 */
```

[src/persona/emotions.ts:86](../src/persona/emotions.ts#L86)

```ts
/** 键 → 心情项。 */
```

[src/persona/emotions.ts:93](../src/persona/emotions.ts#L93)

```ts
/** 键 → 标签（目的引擎的 EMOTION_LABELS 兼容层用）。 */
```

[src/persona/emotions.ts:100](../src/persona/emotions.ts#L100)

```ts
/** 键 → { valence, arousal }。 */
```

[src/persona/emotions.ts:136](../src/persona/emotions.ts#L136)

```ts
// 正负方向差得越多越不像；强弱差按一半权重算
```

[src/persona/emotions.ts:143](../src/persona/emotions.ts#L143)

```ts
/** 向量归一化：只认配置里现存的键，每维钳到 0~1；未知键丢弃（用户删项后旧向量自然瘦下来）。 */
```

[src/persona/emotions.ts:156](../src/persona/emotions.ts#L156)

```ts
/** 先按半衰期衰减上一轮的心情向量，再按 boost 的权重调整触发项。 */
```

[src/persona/emotions.ts:180](../src/persona/emotions.ts#L180)

```ts
// 抬升权重钳在 0~1：一次抬满就是「满格」，多次叠加也不会超过 1
```

[src/persona/persona-look.ts:1](../src/persona/persona-look.ts#L1)

```ts
// 人格外貌：独立保存多张人设图与文字，图片仅供视觉解析和生图参考。
```

[src/persona/persona-look.ts:33](../src/persona/persona-look.ts#L33)

```ts
/** 校验实际字节签名，不信任上传的扩展名或 Content-Type。 */
```

[src/persona/persona-look.ts:56](../src/persona/persona-look.ts#L56)

```ts
// 旧单图按第一张展示，读取不修改用户文件；首次写操作再保存图片清单。
```

[src/persona/persona-look.ts:74](../src/persona/persona-look.ts#L74)

```ts
/** 指定 id 取单图；省略时取第一张，兼容现有单参考图生图服务。 */
```

[src/persona/persona-look.ts:92](../src/persona/persona-look.ts#L92)

```ts
/** 只读取开启的参考图；关闭的图片即使损坏也不影响生图。 */
```

[src/persona/persona-look.ts:115](../src/persona/persona-look.ts#L115)

```ts
/** append 新增；imageId 替换指定图片；旧调用仅在至多一张图时保持替换语义。 */
```

[src/persona/persona-look.ts:181](../src/persona/persona-look.ts#L181)

```ts
/** 只返回描述，面板确认保存后才写入人格。独立模型不受聊天视觉开关影响。 */
```

[src/persona/personas.ts:1](../src/persona/personas.ts#L1)

```ts
// 首次启动将 data/personas 中的内置人格卡复制到用户数据目录，供面板编辑。
```

[src/persona/personas.ts:18](../src/persona/personas.ts#L18)

```ts
// 仅在启动时更新仍与发行版完全相同的默认卡，用户编辑的角色卡始终优先。
```

[src/persona/personas.ts:37](../src/persona/personas.ts#L37)

```ts
// 数据目录可能是只读的（例如 DSH 的 ACL 沙盒）：继续用插件自带人格，不能因此让整个插件挂载失败。
```

[src/persona/personas.ts:63](../src/persona/personas.ts#L63)

```ts
/** 这件事属于哪个人格：收消息、会话事件、定时任务在入口固定，整条异步链都带着。 */
```

[src/persona/personas.ts:66](../src/persona/personas.ts#L66)

```ts
/** 当前这件事的人格；入口没固定时就是当前人格。 */
```

[src/persona/personas.ts:72](../src/persona/personas.ts#L72)

```ts
/** 根目录里有没有老版本留下的记忆、会话表或聊天流水。 */
```

[src/persona/personas.ts:76](../src/persona/personas.ts#L76)

```ts
/** 老用户还没认领根目录数据。 */
```

[src/persona/personas.ts:79](../src/persona/personas.ts#L79)

```ts
/** 这个人格的数据目录：根目录人格和还没认领时是老路径，其他人格是 persona-data/<id>/。 */
```

[src/persona/personas.ts:86](../src/persona/personas.ts#L86)

```ts
/** 所有有数据的人格目录：[{ id, dir }]，根目录在最前（还没认领时 id 记成当前人格）。 */
```

[src/persona/personas.ts:142](../src/persona/personas.ts#L142)

```ts
/** 名字和正文使用同一张人格卡；不缓存，保存或切换后下一次读取立即生效。 */
```

[src/persona/personas.ts:152](../src/persona/personas.ts#L152)

```ts
/** 这件事所属人格（见 personaNow）文件头的 name；缺失、空白或读取失败时沿用默认名。 */
```

[src/persona/personas.ts:155](../src/persona/personas.ts#L155)

```ts
// parsePersona 默认把 id 当显示名；这里仅接受文件头里明确写出的名字。
```

[src/persona/personas.ts:159](../src/persona/personas.ts#L159)

```ts
/** 旧称只用于识别历史数据，不注入当前人格的提示词。 */
```

[src/persona/personas.ts:175](../src/persona/personas.ts#L175)

```ts
/** 正文、外貌与生图共享同一个回退人格。 */
```

[src/persona/personas.ts:180](../src/persona/personas.ts#L180)

```ts
/** 角色卡只允许引用以下本地时间字段，编辑器始终保留原文。 */
```

[src/persona/personas.ts:189](../src/persona/personas.ts#L189)

```ts
/** 当前人格正文；找不到就退回第一个，再不行给一句兜底，保证提示词变量永远有值。 */
```

[src/persona/personas.ts:202](../src/persona/personas.ts#L202)

```ts
// 授权由运行时核验，群聊提示词不需要携带管理者的私人身份对应关系。
```

[src/persona/personas.ts:225](../src/persona/personas.ts#L225)

```ts
// 表情包关着就不教她发
```

[src/persona/personas.ts:228](../src/persona/personas.ts#L228)

```ts
// QQ 自带的小黄脸：夹在文字里发
```

[src/persona/personas.ts:234](../src/persona/personas.ts#L234)

```ts
// 只在功能真的能用时告诉她，免得答应了做不到
```

[src/persona/personas.ts:259](../src/persona/personas.ts#L259)

```ts
// group-owner = 群聊里主人给开了本机工具的档：人格还是群聊的口气，但手上真有工具。
```

[src/security/approval.ts:1](../src/security/approval.ts#L1)

```ts
// DSH 要授权时，在主人 QQ 私聊里问一句，回复「确认」就批准这一次。
```

[src/security/approval.ts:6](../src/security/approval.ts#L6)

```ts
// 只处理主人私聊会话发起的请求：别的会话照旧交给 DSH 界面。网页也同时能点，谁先答算谁。
```

[src/security/approval.ts:20](../src/security/approval.ts#L20)

```ts
// 排队的请求：一次只问一条，「确认」只对正在问的这条生效
```

[src/security/approval.ts:26](../src/security/approval.ts#L26)

```ts
/** 这个会话的授权请求归 QQ 问：通知那边就不用再发一条。 */
```

[src/security/approval.ts:36](../src/security/approval.ts#L36)

```ts
// 等待时长可配置：不到 1 分钟就按秒说，别显示「0 分钟」
```

[src/security/approval.ts:57](../src/security/approval.ts#L57)

```ts
/** QQ 不问的会话（开关关着、群聊、别人的私聊）：网页开着没人点时 DSH 会一直等，回合结束不了，后面的消息全堵死。 */
```

[src/security/approval.ts:78](../src/security/approval.ts#L78)

```ts
// 网页那边也能答：有结果就收掉 QQ 这边的问题；没人答（unavailable）就继续等主人回 QQ
```

[src/security/approval.ts:86](../src/security/approval.ts#L86)

```ts
/** 主人的私聊回复。是对审批的回答就返回 true，不再交给她。 */
```

[src/security/danger.ts:52](../src/security/danger.ts#L52)

```ts
/** 只在命令位置才算的危险命令词。 */
```

[src/security/danger.ts:68](../src/security/danger.ts#L68)

```ts
/** parted 的只读形式：只要同一段里没有写操作子命令，就放行。 */
```

[src/security/danger.ts:74](../src/security/danger.ts#L74)

```ts
/** 去掉最外层一层引号（tokenizer 保留引号）。 */
```

[src/security/danger.ts:81](../src/security/danger.ts#L81)

```ts
// 双引号里的 " 是引号转义，恢复回来再交给下一层扫描（bash -c "bash -c \"…\""）
```

[src/security/danger.ts:88](../src/security/danger.ts#L88)

```ts
/** 命令名取 basename、转小写（兼容 /usr/bin/mkfs、C:\Windows\system32\format.exe）。 */
```

[src/security/danger.ts:93](../src/security/danger.ts#L93)

```ts
/** 按 shell 分隔符切段，尊重引号；不切重定向 `>`，免得 `cat x > /dev/sda` 被拆散。 */
```

[src/security/danger.ts:117](../src/security/danger.ts#L117)

```ts
/** 命令前的修饰词：跳过它们继续找真正的命令。 */
```

[src/security/danger.ts:131](../src/security/danger.ts#L131)

```ts
/** tokens 里第一个「真正执行命令」的下标；跳过 sudo/env 等前缀和变量赋值。 */
```

[src/security/danger.ts:140](../src/security/danger.ts#L140)

```ts
// command -v / -V 只是查存在，不执行
```

[src/security/danger.ts:171](../src/security/danger.ts#L171)

```ts
/** 命令位置规则：命中返回中文标签，不命中返回 ''。 */
```

[src/security/danger.ts:201](../src/security/danger.ts#L201)

```ts
/** 这些命令的参数里可能还套着一条命令，尽量把内层也扫一遍。 */
```

[src/security/danger.ts:216](../src/security/danger.ts#L216)

```ts
// 跳过单引号字面量
```

[src/security/danger.ts:254](../src/security/danger.ts#L254)

```ts
/** 跳过一组前置选项（含带参数的选项），返回第一个非选项 token 的下标。 */
```

[src/security/danger.ts:266](../src/security/danger.ts#L266)

```ts
/** 命令位置扫描；遇到 sh -c / pwsh -Command / cmd /c 时递归扫描它的 payload。 */
```

[src/security/danger.ts:269](../src/security/danger.ts#L269)

```ts
// 命令替换里的内容会被真正执行：递归扫描
```

[src/security/danger.ts:293](../src/security/danger.ts#L293)

```ts
// 其他「参数里套命令」的常见写法：eval / xargs / find -exec / ssh 远端命令
```

[src/security/danger.ts:333](../src/security/danger.ts#L333)

```ts
/** 剥 PowerShell here-string 正文；不平衡返回 null（调用方按原文 fail-closed）。 */
```

[src/security/danger.ts:351](../src/security/danger.ts#L351)

```ts
/** 剥 bash heredoc 正文；不平衡返回 null（调用方按原文 fail-closed）。 */
```

[src/security/danger.ts:382](../src/security/danger.ts#L382)

```ts
/** 解析不平衡时的「宽匹配」：状态不确定就宁可多拦，仍按老规则思路扫全文。 */
```

[src/security/danger.ts:391](../src/security/danger.ts#L391)

```ts
/** 规则全套扫描（供递归 payload 复用）。 */
```

[src/security/danger.ts:395](../src/security/danger.ts#L395)

```ts
// heredoc / here-string / 引号状态不确定：按原文宽匹配，保持 fail-closed
```

[src/security/danger.ts:409](../src/security/danger.ts#L409)

```ts
/** 判断一条命令是否危险；返回命中的规则（含中文标签），不危险返回 null。 */
```

[src/security/danger.ts:444](../src/security/danger.ts#L444)

```ts
// chatId → { resolve, timer }
```

[src/security/danger.ts:462](../src/security/danger.ts#L462)

```ts
// DSH 的智能体团队是全局工具，打开后群聊会话也拿得到；成员有电脑权限，只有主人私聊能用
```

[src/security/danger.ts:484](../src/security/danger.ts#L484)

```ts
// 判断不出来（抛错）就按老逻辑走，仍然 fail-closed
```

[src/security/danger.ts:490](../src/security/danger.ts#L490)

```ts
// 是我的会话但认不出聊天（比如 QQ 会话刚建立、映射还没落盘）：不敢放也不敢问，仍然拦下
```

[src/security/danger.ts:495](../src/security/danger.ts#L495)

```ts
// 同一个人已经在等确认：别再发第二条，直接拦
```

[src/security/danger.ts:508](../src/security/danger.ts#L508)

```ts
// 注意别 unref：系统就在等这个确认（工具调用被挂住），计时器必须撑着
```

[src/security/danger.ts:519](../src/security/danger.ts#L519)

```ts
// 等待期间可能已经关闭确认开关或换了主人：旧确认不能继续放行
```

[src/security/danger.ts:539](../src/security/danger.ts#L539)

```ts
// 等待期间关闭确认开关：取消旧 pending，不再接受旧确认
```

[src/security/danger.ts:559](../src/security/danger.ts#L559)

```ts
/** 等确认中的数量（测试/排查用） */
```

[src/security/leak-guard.ts:1](../src/security/leak-guard.ts#L1)

```ts
// 出口清洗使用的提示词指纹与原文区间；这里只做识别，不负责投递。
```

[src/security/leak-guard.ts:7](../src/security/leak-guard.ts#L7)

```ts
// 归一化后连续 20 个字符相同才算复读
```

[src/security/leak-guard.ts:9](../src/security/leak-guard.ts#L9)

```ts
/** 一轮里注进提示词的原文快照（出口清洗按它判「模型在复读提示词」）。 */
```

[src/security/leak-guard.ts:12](../src/security/leak-guard.ts#L12)

```ts
/** 系统提示词片段：名字 → 原文 */
```

[src/security/leak-guard.ts:14](../src/security/leak-guard.ts#L14)

```ts
/** 运行时上下文快照 */
```

[src/security/leak-guard.ts:16](../src/security/leak-guard.ts#L16)

```ts
/** 这一轮注入的相关记忆原文 */
```

[src/security/leak-guard.ts:18](../src/security/leak-guard.ts#L18)

```ts
/** 用户这一句的正文 */
```

[src/security/leak-guard.ts:50](../src/security/leak-guard.ts#L50)

```ts
// 记录变量最终渲染值（包括模块改写），不在发送时重新生成人格或规则。
```

[src/security/leak-guard.ts:73](../src/security/leak-guard.ts#L73)

```ts
// 模型有时只把快照尾巴抄出来（块头没抄），这些行本身足够特别，单独出现也要剔。
```

[src/security/leak-guard.ts:103](../src/security/leak-guard.ts#L103)

```ts
/** 与 runtime context 同理：块头命中后一路吃到第一行不是注入内容的行。 */
```

[src/security/leak-guard.ts:131](../src/security/leak-guard.ts#L131)

```ts
// 私聊标签很明确，省略时间、昵称带括号的变体也拦。遇到气泡边界就停止。
```

[src/security/leak-guard.ts:143](../src/security/leak-guard.ts#L143)

```ts
/** 返回伪造聊天记录整行的删除区间（含行尾换行）。 */
```

[src/security/leak-guard.ts:165](../src/security/leak-guard.ts#L165)

```ts
// 主动搭话/房间模块的背景块会作为普通 user 文本进入模型；模型续写时从任意位置抄到结尾。
```

[src/security/leak-guard.ts:192](../src/security/leak-guard.ts#L192)

```ts
/** 运行时的记忆摘录按原文格式清理，主人询问人设时的复读豁免不适用。 */
```

[src/security/leak-guard.ts:208](../src/security/leak-guard.ts#L208)

```ts
/** 固定注入块即使很短也识别；正文里的普通「刚才聊到的」不算。 */
```

[src/security/leak-guard.ts:224](../src/security/leak-guard.ts#L224)

```ts
// 单行提醒到换行/气泡结束；不吞掉下一行正常回复。
```

[src/security/leak-guard.ts:249](../src/security/leak-guard.ts#L249)

```ts
// 块头没被抄出来、只剩尾巴时，头部那条规则不会触发；按行再兜一次（只认足够特别的前缀）。
```

[src/security/leak-guard.ts:274](../src/security/leak-guard.ts#L274)

```ts
// 有名：Image "名字" (sha256:...) ; 无名（dsh-llm 的真实格式）：Image sha256:...
```

[src/security/leak-guard.ts:278](../src/security/leak-guard.ts#L278)

```ts
// 图片超出限制时的占位：... Normalized copy ... 真实路径
```

[src/security/leak-guard.ts:290](../src/security/leak-guard.ts#L290)

```ts
// 用户这一轮自己说的话不算复读：同样归一化后再排除。
```

[src/security/leak-guard.ts:294](../src/security/leak-guard.ts#L294)

```ts
// 聊天原话与她自己的说话习惯不是规则；仍由固定块识别去掉注入外壳。
```

[src/security/leak-guard.ts:300](../src/security/leak-guard.ts#L300)

```ts
// 20 字和 18 字两种 shingle：短一点的复读片段/被标点打断的也能拦住，误伤靠 18 字下限控制。
```

[src/security/leak-guard.ts:312](../src/security/leak-guard.ts#L312)

```ts
/** 合并命中的连续窗口后，调用方只删复读的部分（格式化变体也算），保留同一行里的正常话。 */
```

[src/tools/index.ts:4](../src/tools/index.ts#L4)

```ts
/** JSON Schema 的一个属性（类型 + 说明，可带 items / enum 等）。 */
```

[src/tools/index.ts:13](../src/tools/index.ts#L13)

```ts
/** 模型传进来的参数：结构由 properties 声明的 JSON Schema 决定，只有运行时才知道真值。 */
```

[src/tools/index.ts:16](../src/tools/index.ts#L16)

```ts
/** 工具执行时宿主给的环境（工具会话、日志之类），插件不定义它的形状，透传即可。 */
```

[src/tools/index.ts:19](../src/tools/index.ts#L19)

```ts
/** 结果里的内容块（文本 / 图片），和 DSH 的 output.render 同形。 */
```

[src/tools/index.ts:22](../src/tools/index.ts#L22)

```ts
/** 工具执行结果（会被 JSON 序列化后交给模型）。 */
```

[src/tools/index.ts:25](../src/tools/index.ts#L25)

```ts
/** 内容的块的最小形状：render 的默认实现只读这两个字段。 */
```

[src/tools/index.ts:28](../src/tools/index.ts#L28)

```ts
/** defineTool 的入参。 */
```

[src/tools/index.ts:37](../src/tools/index.ts#L37)

```ts
/** 慢工具：卡住超过 1.5 秒先往 QQ 发这条提示。 */
```

[src/tools/index.ts:41](../src/tools/index.ts#L41)

```ts
/** 默认执行器在失败时提供 ok 和 message，插件可声明额外的结果字段。 */
```

[src/tools/index.ts:50](../src/tools/index.ts#L50)

```ts
/** defineTool 的产物。 */
```

[src/types/adapter/adapter.ts:21](../src/types/adapter/adapter.ts#L21)

```ts
/** 群号 / 私聊用户号 / 频道号。 */
```

[src/types/adapter/adapter.ts:23](../src/types/adapter/adapter.ts#L23)

```ts
/** 发消息的人。 */
```

[src/types/adapter/adapter.ts:36](../src/types/adapter/adapter.ts#L36)

```ts
/** 平台原始事件：核心不解析，原样转给模块。 */
```

[src/types/adapter/adapter.ts:51](../src/types/adapter/adapter.ts#L51)

```ts
/** 非消息事件（加群、撤回、上线/下线……）原样转给模块。 */
```

[src/types/adapter/adapter.ts:53](../src/types/adapter/adapter.ts#L53)

```ts
/** 把 `<voice>` 里的文字合成音频；宿主没接 TTS 时返回空串。 */
```

[src/types/adapter/adapter.ts:55](../src/types/adapter/adapter.ts#L55)

```ts
/** 宿主给这个平台的能力表：适配器可以用它回答 `bot.supports()`。 */
```

[src/types/adapter/adapter.ts:59](../src/types/adapter/adapter.ts#L59)

```ts
/** 面板「机器人列表」里一行的只读快照。 */
```

[src/types/adapter/adapter.ts:65](../src/types/adapter/adapter.ts#L65)

```ts
/** 适配器声明的显示名，没写就用 platform。 */
```

[src/types/adapter/adapter.ts:70](../src/types/adapter/adapter.ts#L70)

```ts
/** 可投递的标准事件；省略表示上游没有声明。 */
```

[src/types/adapter/adapter.ts:72](../src/types/adapter/adapter.ts#L72)

```ts
/** 平台名，进 `Target.platform`：qq / discord / telegram …… */
```

[src/types/adapter/adapter.ts:79](../src/types/adapter/adapter.ts#L79)

```ts
/** 面板里展示的名字。 */
```

[src/types/adapter/adapter.ts:92](../src/types/adapter/adapter.ts#L92)

```ts
/** 断开连接。没实现时只从注册表摘掉。 */
```

[src/types/adapter/adapter.ts:98](../src/types/adapter/adapter.ts#L98)

```ts
/** 断开 + 摘注册表 + 发下线事件；重复调用无副作用。 */
```

[src/types/adapter/bot.ts:30](../src/types/adapter/bot.ts#L30)

```ts
/** Author of the incoming message when sending a reply. */
```

[src/types/adapter/bot.ts:93](../src/types/adapter/bot.ts#L93)

```ts
/** 默认使用频道 ID。按私聊用户 ID 查询时，由适配器解析直聊频道。 */
```

[src/types/adapter/bot.ts:97](../src/types/adapter/bot.ts#L97)

```ts
/** 平台分页游标；不传取最近一页。 */
```

[src/types/adapter/bot.ts:102](../src/types/adapter/bot.ts#L102)

```ts
/** 聊天里收到的文件。`id`/`extra` 是平台给的取件凭据，原样交还给 `getFileUrl`。 */
```

[src/types/adapter/bot.ts:151](../src/types/adapter/bot.ts#L151)

```ts
/** 显示「正在输入」。平台没有这个能力时什么也不做。 */
```

[src/types/adapter/bot.ts:153](../src/types/adapter/bot.ts#L153)

```ts
/** 把聊天文件换成可下载地址；拿不到返回空串。 */
```

[src/types/core/element.ts:9](../src/types/core/element.ts#L9)

```ts
/** 元素类型：text / at / image / voice / video / file / face / quote / forward …… */
```

[src/types/core/element.ts:19](../src/types/core/element.ts#L19)

```ts
/** 能喂给 `h()` / `h.parse()` / 发送接口的所有形态。 */
```

[src/types/core/element.ts:22](../src/types/core/element.ts#L22)

```ts
/** `h.select()` 的选择器：类型名，或自定义断言。 */
```

[src/types/core/element.ts:45](../src/types/core/element.ts#L45)

```ts
/** 按平台能力把发不出去的元素换成文字占位符。 */
```

[src/types/core/session.ts:52](../src/types/core/session.ts#L52)

```ts
/** 入站元素树；取不到就留空，`content` 是它的纯文本投影。 */
```

[src/types/core/session.ts:56](../src/types/core/session.ts#L56)

```ts
/** 挂了管线之后，`session.execute()` 才能用。 */
```

[src/types/core/session.ts:94](../src/types/core/session.ts#L94)

```ts
/** 发回当前会话：群发群、私聊发私聊。可以多次调用，每次一条独立消息。 */
```

[src/types/core/session.ts:96](../src/types/core/session.ts#L96)

```ts
/** 主动私聊指定用户，和当前会话在哪儿无关。 */
```

[src/types/core/session.ts:98](../src/types/core/session.ts#L98)

```ts
/** 主动发到指定频道。 */
```

[src/types/core/target.ts:11](../src/types/core/target.ts#L11)

```ts
/** 平台名：qq / discord / telegram …… 与 BotLike.platform 同源。 */
```

[src/types/core/target.ts:13](../src/types/core/target.ts#L13)

```ts
/** 具体哪个机器人实例。同一个平台可以挂多个号。 */
```

[src/types/core/target.ts:16](../src/types/core/target.ts#L16)

```ts
/** 群号 / 用户号 / 频道号，统一存字符串。 */
```

[src/types/memory.ts:8](../src/types/memory.ts#L8)

```ts
/** 平台侧原文的溯源信息（「看到过」类记忆用）。 */
```

[src/types/memory.ts:18](../src/types/memory.ts#L18)

```ts
/** 跟进事项：隔几天再问一次，问满两次就放下。 */
```

[src/types/memory.ts:22](../src/types/memory.ts#L22)

```ts
/** 跟进时要问的原话。 */
```

[src/types/memory.ts:26](../src/types/memory.ts#L26)

```ts
/** 一条记忆。 */
```

[src/types/memory.ts:39](../src/types/memory.ts#L39)

```ts
/** 最后一次改动时间，算遗忘用。 */
```

[src/types/memory.ts:41](../src/types/memory.ts#L41)

```ts
/** 这件事在聊天里说出来的时间，给她看的是这个。 */
```

[src/types/memory.ts:54](../src/types/memory.ts#L54)

```ts
/** 事实档位：0~3 是数字档，'core' 是永久档，历史数据两种都有。 */
```

[src/types/memory.ts:63](../src/types/memory.ts#L63)

```ts
/** 归档进「星云」的摘要条目。 */
```

[src/types/memory.ts:80](../src/types/memory.ts#L80)

```ts
/** 整份记忆库。 */
```

[src/types/memory.ts:89](../src/types/memory.ts#L89)

```ts
/** 写入一条记忆时的入参。 */
```

[src/types/memory.ts:114](../src/types/memory.ts#L114)

```ts
/** 记忆星图上的星点状态。 */
```

[src/types/plugin/ctx.ts:15](../src/types/plugin/ctx.ts#L15)

```ts
/** 一条广播的结果：谁发成了、谁没发成、为什么。 */
```

[src/types/plugin/ctx.ts:27](../src/types/plugin/ctx.ts#L27)

```ts
/** 文本改写类调用的通用参数。 */
```

[src/types/plugin/ctx.ts:29](../src/types/plugin/ctx.ts#L29)

```ts
/** 追加的语气 / 风格要求，例如「保持原意，更口语一点」。 */
```

[src/types/plugin/ctx.ts:31](../src/types/plugin/ctx.ts#L31)

```ts
/** 输出上限，默认由实现决定。 */
```

[src/types/plugin/ctx.ts:34](../src/types/plugin/ctx.ts#L34)

```ts
/** 指定模型；不写就跟随面板设置。 */
```

[src/types/plugin/ctx.ts:39](../src/types/plugin/ctx.ts#L39)

```ts
/** 摘要长度上限（字），默认 200。 */
```

[src/types/plugin/ctx.ts:43](../src/types/plugin/ctx.ts#L43)

```ts
/** 指令签名里解析出来的一个参数。 */
```

[src/types/plugin/ctx.ts:46](../src/types/plugin/ctx.ts#L46)

```ts
/** 参数类型：string / number / text（text = 后面整段话）。 */
```

[src/types/plugin/ctx.ts:51](../src/types/plugin/ctx.ts#L51)

```ts
/** 指令回调拿到的上下文。 */
```

[src/types/plugin/ctx.ts:54](../src/types/plugin/ctx.ts#L54)

```ts
/** 命中的指令名（第一个词）。 */
```

[src/types/plugin/ctx.ts:56](../src/types/plugin/ctx.ts#L56)

```ts
/** 指令后面那一整段原文。 */
```

[src/types/plugin/ctx.ts:83](../src/types/plugin/ctx.ts#L83)

```ts
/** 手动撤销（一般不用，模块卸载会自动撤）。 */
```

[src/types/plugin/ctx.ts:87](../src/types/plugin/ctx.ts#L87)

```ts
/** `ctx.server.get/post` 的处理函数，参数就是 Node 的 req/res。 */
```

[src/types/plugin/ctx.ts:137](../src/types/plugin/ctx.ts#L137)

```ts
/** 润色：保留原意，只修病句、补标点、顺语序。 */
```

[src/types/plugin/ctx.ts:139](../src/types/plugin/ctx.ts#L139)

```ts
/** 改写：按 `instruction` 换一种说法（正式 / 口语 / 简短……）。 */
```

[src/types/plugin/ctx.ts:141](../src/types/plugin/ctx.ts#L141)

```ts
/** 摘要：压到 `maxLength` 字以内，只留事实。 */
```

[src/types/plugin/ctx.ts:145](../src/types/plugin/ctx.ts#L145)

```ts
/** `ctx.tts`：文字转语音，返回可直接发送的音频地址或 data URL。 */
```

[src/types/plugin/ctx.ts:150](../src/types/plugin/ctx.ts#L150)

```ts
/** `ctx.think`：以她的人格跑一轮后台会话（不发到任何聊天），返回模型输出的正文。 */
```

[src/types/plugin/ctx.ts:153](../src/types/plugin/ctx.ts#L153)

```ts
/** 同一插件里区分多个后台会话。 */
```

[src/types/plugin/ctx.ts:169](../src/types/plugin/ctx.ts#L169)

```ts
/** `ctx.chatLog`：她的聊天流水（只读当天 + 追加一条旁白）。 */
```

[src/types/plugin/ctx.ts:175](../src/types/plugin/ctx.ts#L175)

```ts
/** `ctx.chat`：她所在聊天的运行态。房间键用 roomKey(target)；没有聊天中枢时 available 为 false。 */
```

[src/types/plugin/ctx.ts:234](../src/types/plugin/ctx.ts#L234)

```ts
/** HTTP 插件提供的出站请求，以及兼容旧面板的入站请求辅助方法。 */
```

[src/types/plugin/ctx.ts:244](../src/types/plugin/ctx.ts#L244)

```ts
/** `ctx.text`：模型输出进平台前的清洗。 */
```

[src/types/plugin/ctx.ts:246](../src/types/plugin/ctx.ts#L246)

```ts
/** 去掉内部标签、提示词回声、Markdown；返回可以直接发出去的纯文本。 */
```

[src/types/plugin/ctx.ts:248](../src/types/plugin/ctx.ts#L248)

```ts
/** 模型选择了沉默（[沉默] 或只有标点）。 */
```

[src/types/plugin/ctx.ts:250](../src/types/plugin/ctx.ts#L250)

```ts
/** 平台已确认本次投递。 */
```

[src/types/plugin/ctx.ts:254](../src/types/plugin/ctx.ts#L254)

```ts
/** 管线本体（`ctx.middleware` 要挂到它上面）。 */
```

[src/types/plugin/ctx.ts:288](../src/types/plugin/ctx.ts#L288)

```ts
/** 读当前全局配置（每次读都拿最新的，不是加载时的快照）。 */
```

[src/types/plugin/ctx.ts:296](../src/types/plugin/ctx.ts#L296)

```ts
/** 注册面板页面（内核把页面表交给前端侧栏）。 */
```

[src/types/plugin/ctx.ts:298](../src/types/plugin/ctx.ts#L298)

```ts
/** 记忆模块的本地预览入口（内核注入，只有 memory 用）。 */
```

[src/types/plugin/ctx.ts:300](../src/types/plugin/ctx.ts#L300)

```ts
/** 内核服务表（voice / sing / database / ffmpeg…）。 */
```

[src/types/plugin/ctx.ts:305](../src/types/plugin/ctx.ts#L305)

```ts
/** 面板路由路径，例如 /sandbox 或 /adapters/qq。 */
```

[src/types/plugin/ctx.ts:307](../src/types/plugin/ctx.ts#L307)

```ts
/** 侧栏显示的名字。 */
```

[src/types/plugin/ctx.ts:309](../src/types/plugin/ctx.ts#L309)

```ts
/** 图标（emoji 或内置图标名）。 */
```

[src/types/plugin/ctx.ts:311](../src/types/plugin/ctx.ts#L311)

```ts
/** 排序权重，小的在前。 */
```

[src/types/plugin/ctx.ts:313](../src/types/plugin/ctx.ts#L313)

```ts
/** 页面分类元数据。控制台在独立页面栏展示已注册的路由。 */
```

[src/types/plugin/ctx.ts:315](../src/types/plugin/ctx.ts#L315)

```ts
/** 页面地址。给绝对地址（http://…）时直接用它，否则按插件路由前缀拼。 */
```

[src/types/plugin/ctx.ts:336](../src/types/plugin/ctx.ts#L336)

```ts
/** @deprecated Framework APIs inherit the instance lifetime. Use scope.run for native I/O. */
```

[src/types/plugin/ctx.ts:357](../src/types/plugin/ctx.ts#L357)

```ts
/** 本插件的配置对象（活值）。 */
```

[src/types/plugin/ctx.ts:359](../src/types/plugin/ctx.ts#L359)

```ts
/** 全局配置。 */
```

[src/types/plugin/ctx.ts:363](../src/types/plugin/ctx.ts#L363)

```ts
/** 保存本插件的配置。 */
```

[src/types/plugin/ctx.ts:365](../src/types/plugin/ctx.ts#L365)

```ts
/** 定时器随模块卸载自动回收（Cordis 的 effect 语义），不要用裸 setInterval。 */
```

[src/types/plugin/ctx.ts:375](../src/types/plugin/ctx.ts#L375)

```ts
/** 入站中间件，默认挂在 `middleware` 段。 */
```

[src/types/plugin/ctx.ts:377](../src/types/plugin/ctx.ts#L377)

```ts
/** 注册本地指令：不经过 AI，用户发「/名字 参数」直接命中。 */
```

[src/types/plugin/ctx.ts:383](../src/types/plugin/ctx.ts#L383)

```ts
/** 已注册的指令；给了会话就只列它有权用的。 */
```

[src/types/plugin/ctx.ts:388](../src/types/plugin/ctx.ts#L388)

```ts
/** 构建工具定义（纯构造，不注册）；多个工具用 ctx.tool(工厂函数) 一起挂。 */
```

[src/types/plugin/ctx.ts:390](../src/types/plugin/ctx.ts#L390)

```ts
/** 给面板加 HTTP 接口（`/aurabot/api/ext/<id>/…`）。 */
```

[src/types/plugin/ctx.ts:392](../src/types/plugin/ctx.ts#L392)

```ts
/** 在面板侧栏注册一个页面。 */
```

[src/types/plugin/ctx.ts:394](../src/types/plugin/ctx.ts#L394)

```ts
/** 日志：info / warn / debug / error；debug 只在调试模式输出。 */
```

[src/types/plugin/ctx.ts:396](../src/types/plugin/ctx.ts#L396)

```ts
/** DeepSeek Harness 的 ctx。 */
```

[src/types/plugin/ctx.ts:398](../src/types/plugin/ctx.ts#L398)

```ts
/** 取另一个模块的导出对象；没在跑返回 null。 */
```

[src/types/plugin/ctx.ts:400](../src/types/plugin/ctx.ts#L400)

```ts
/** 注册一项能力（服务），模块卸载自动摘掉；别的插件用 ctx.get(name) 取。 */
```

[src/types/plugin/ctx.ts:402](../src/types/plugin/ctx.ts#L402)

```ts
/** 取服务，没有就抛错（比 get 更适合必须可用的场合）。 */
```

[src/types/plugin/ctx.ts:404](../src/types/plugin/ctx.ts#L404)

```ts
/** 服务表。 */
```

[src/types/plugin/ctx.ts:406](../src/types/plugin/ctx.ts#L406)

```ts
/** 取另一个模块导出对象的懒代理（对方晚加载也能用）。 */
```

[src/types/plugin/ctx.ts:408](../src/types/plugin/ctx.ts#L408)

```ts
/** 另一个模块是否在跑。 */
```

[src/types/plugin/ctx.ts:410](../src/types/plugin/ctx.ts#L410)

```ts
/** 这个 ID 是不是主人（支持多个主人 ID）。 */
```

[src/types/plugin/ctx.ts:412](../src/types/plugin/ctx.ts#L412)

```ts
/** 每轮回复前追加一段上下文。 */
```

[src/types/plugin/ctx.ts:414](../src/types/plugin/ctx.ts#L414)

```ts
/** 追加到系统提示的规则行。 */
```

[src/types/plugin/ctx.ts:416](../src/types/plugin/ctx.ts#L416)

```ts
/** 出站治理面。 */
```

[src/types/plugin/ctx.ts:418](../src/types/plugin/ctx.ts#L418)

```ts
/** 直接问一次模型（不进会话）。 */
```

[src/types/plugin/ctx.ts:420](../src/types/plugin/ctx.ts#L420)

```ts
/** 以人格跑一轮后台会话，返回正文；失败抛错。 */
```

[src/types/plugin/ctx.ts:423](../src/types/plugin/ctx.ts#L423)

```ts
/** 后台会话还在退避期就返回重试时间，否则 null。 */
```

[src/types/plugin/ctx.ts:430](../src/types/plugin/ctx.ts#L430)

```ts
/** 工具执行时：这一轮说话的人是不是全是主人。 */
```

[src/types/plugin/ctx.ts:433](../src/types/plugin/ctx.ts#L433)

```ts
/** 适配器实例：连接 → 上线 → 可用；模块卸载时自动断开。 */
```

[src/types/plugin/ctx.ts:435](../src/types/plugin/ctx.ts#L435)

```ts
/** 当前插件作用域内已注册的机器人。 */
```

[src/types/plugin/ctx.ts:440](../src/types/plugin/ctx.ts#L440)

```ts
/** @deprecated 仅供已发布的插件兼容。 */
```

[src/types/plugin/ctx.ts:442](../src/types/plugin/ctx.ts#L442)

```ts
/** 往模块总线发一个自定义事件（别的模块 `ctx.on(名字)` 能收到）。 */
```

[src/types/plugin/ctx.ts:445](../src/types/plugin/ctx.ts#L445)

```ts
/** 事件：`dispose` 走卸载队列，其它自定义事件照常。 */
```

[src/types/plugin/ctx.ts:474](../src/types/plugin/ctx.ts#L474)

```ts
/** 这个模块专属的数据目录（自动建好）：`data/plugins/@scope/name/`，多实例时按实例分开。 */
```

[src/types/plugin/ctx.ts:476](../src/types/plugin/ctx.ts#L476)

```ts
/** 本插件实例的系统临时目录，可再生成的缓存放在这里。 */
```

[src/types/plugin/database.ts:33](../src/types/plugin/database.ts#L33)

```ts
/** Publish identity_subject changes only after committing them on this provider. */
```

[src/types/plugin/database.ts:36](../src/types/plugin/database.ts#L36)

```ts
// A native Minato provider may execute its own queries (e.g. a LevelDB-backed driver).
```

[src/types/plugin/pipeline.ts:17](../src/types/plugin/pipeline.ts#L17)

```ts
/** 指令前缀，`null` 表示无前缀。默认 `[null, '/']`。 */
```

[src/types/plugin/pipeline.ts:19](../src/types/plugin/pipeline.ts#L19)

```ts
/** 指令消费后要不要继续走中间件。默认 false（开发中开关）。 */
```

[src/types/plugin/pipeline.ts:25](../src/types/plugin/pipeline.ts#L25)

```ts
/** 中间件名，供 `before` / `after` 定位；不写就自动编号。 */
```

[src/types/plugin/pipeline.ts:35](../src/types/plugin/pipeline.ts#L35)

```ts
/** 管线只需要这几个字段，避免把整个 Session 类拖进契约。 */
```

[src/types/plugin/pipeline.ts:42](../src/types/plugin/pipeline.ts#L42)

```ts
/** 会话归属（回写时拼 chatId 用）。 */
```

[src/types/plugin/pipeline.ts:45](../src/types/plugin/pipeline.ts#L45)

```ts
/** 这条会话往外发过几次；中间件抛错时用它判断「是不是已经认领了这条消息」。 */
```

[src/types/plugin/pipeline.ts:47](../src/types/plugin/pipeline.ts#L47)

```ts
/** 已经发出去的内容（出站回写），新的在末尾；宿主进模型前读走并清空。 */
```

[src/types/plugin/pipeline.ts:61](../src/types/plugin/pipeline.ts#L61)

```ts
/** 有没有被消费（消费后不再进模型）。 */
```

[src/types/plugin/pipeline.ts:63](../src/types/plugin/pipeline.ts#L63)

```ts
/** 哪一段消费的 */
```

[src/types/plugin/pipeline.ts:70](../src/types/plugin/pipeline.ts#L70)

```ts
/** 已注册指令的公开描述（帮助、面板、权限目录用）。 */
```

[src/types/plugin/pipeline.ts:81](../src/types/plugin/pipeline.ts#L81)

```ts
/** 权限不够时的委托判定：返回 true 就按已授权执行。 */
```

[src/types/plugin/pipeline.ts:96](../src/types/plugin/pipeline.ts#L96)

```ts
/** 注册它的模块 id。 */
```

[src/types/plugin/pipeline.ts:99](../src/types/plugin/pipeline.ts#L99)

```ts
/** 主名；别名注册时指向主名。 */
```

[src/types/plugin/pipeline.ts:105](../src/types/plugin/pipeline.ts#L105)

```ts
/** 只对满足条件的会话生效；不匹配时当作这条不是指令，继续走中间件与模型。 */
```

[src/types/plugin/pipeline.ts:109](../src/types/plugin/pipeline.ts#L109)

```ts
/** 某一段出错时抛给宿主的信息（插件写错了要有地方看见，不能静默吞掉）。 */
```

[src/types/plugin/silk.ts:5](../src/types/plugin/silk.ts#L5)

```ts
/** 音频时长，单位为毫秒。 */
```

[src/types/plugin/silk.ts:10](../src/types/plugin/silk.ts#L10)

```ts
/** WAV 数据的采样率可填 0；裸 PCM 需指定采样率。 */
```

[src/types/plugin/silk.ts:20](../src/types/plugin/silk.ts#L20)

```ts
/** AuraBot 的文件接口：返回 QQ 可发送的腾讯 SILK 文件的绝对路径。 */
```
