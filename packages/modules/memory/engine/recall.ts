import { authorizedGroup, receivesGroupMemory } from '../../../../src/chat/memory-sharing.ts'
import { personaNow } from '../../../../src/persona/personas.ts'
import { isOwnerRoom, ownersForRoom } from '../../../../src/core/config/owners.ts'
import { isPrivateRoom, isSharedRoom, roomOf } from '../../../../src/core/bot/room.ts'
import { join } from 'node:path'
import { readJson, writeJson } from '../../../../src/core/store/index.ts'
import type { RecallAsyncOptions, RecallOptions, VectorHitsOptions } from './types.ts'
import { ASSOC_MIN_SIM, ASSOC_LIMIT, ASSOC_RECALL_LIMIT, ASSOC_HOPS, ASSOC_HOP_DECAY, ASSOC_BUMP, ASSOC_BUMP_EVERY, TIER_GROW, isCurrent, pastWindow, assocSignature, cleanAssocMap, search, isPersonalMemory, AGREEMENT_QUERY, isAgreementMemory, EVENT_QUERY, retention, parseMemoryCommand, compressionClusters } from './query/query.ts'

export function createRecall(deps: Record<string, any>) {
  const { vector, reranker, storage, load, save, currentForgetVersion, index, add, getConfig, log, directory } = deps
  const recallFile = () => join(directory, 'recall-log.json')
  const RECALL_KEEP = 200
  const recallLog = readJson(recallFile(), () => []) // 最近想起了什么：给面板看，也留着查回归问题
  const saveRecalls = () => { try { writeJson(recallFile(), recallLog) } catch (error) { log.debug?.('记不下召回日志：', error.message) } }
  /** 行为驱动的升档：被想起来的次数多了、日子久了，importance 慢慢涨，够门槛就升一档。 */
  function growTier(m, cfg) {
    const g = { ...TIER_GROW, ...((cfg ?? getConfig().memory?.tierGrow) || {}) }
    if (g.enabled === false) return
    const now = Date.now()
    const perDay = Math.max(0, Number(g.perDay) || 0)
    // 不能用 `Number(g.cap) || 0.85` —— cap=0 是合法配置（就是「不许自动涨」），
    // 而 0 是假值，会被 || 吞成 0.85，用户把上限调成 0 反而一点用都没有。
    const rawCap = Number(g.cap)
    const cap = Number.isFinite(rawCap) ? Math.max(0, Math.min(1, rawCap)) : 0.85
    // 凑够「被想起的天数」才开始按天涨：一两条偶然想起不该把她记的事推到重要档。
    const earnable = (Number(m.hitDays) || 0) >= (Number(g.minHitDays) || 0)
    if (earnable && perDay > 0) {
      // 老记忆没有 tierSince：**不能拿 at 当起点**，否则一条 3 个月前的记忆今天刚凑够天数，
      // 一次就涨 0.02×90 = 1.8 直接封顶，和「行为驱动、慢慢涨」的设计正好相反。
      // 第一次进入可增长状态时把起点定在现在，之后每次只结算「上次结算到现在」这段。
      const since = Number(m.tierSince) || 0
      if (!since) {
        m.tierSince = now
      } else {
        const days = Math.floor(Math.max(0, (now - since) / 86400_000))
        if (days > 0) {
          m.importance = Math.max(0, Math.min(cap, (Number(m.importance) || 0.5) + perDay * days))
          m.tierSince = since + days * 86400_000
        }
      }
    }
    // 档位有三种形态：
    //   'core' —— 压缩出来的长期印象，**永远不参与升档**（否则会被改写成 tier:3，
    //             compressionClusters 里 `m.tier === 'core'` 的排除就失效，长期印象会被反复压缩）
    //   undefined/null —— **还没分档的普通记忆**，这是合法状态（add() 默认就不设 tier、
    //             容量清理和遗忘曲线也都按「无档位」处理它）。它必须能升档，否则
    //             新用户所有记忆永远停在无档位、记忆加深功能等于没有（实测踩到过）。
    //   0~3 —— 正常档位，参与升档判定
    if (m.tier === 'core') return
    const cur = Number.isInteger(m.tier) ? m.tier : -1
    // 永久档（0）不升不降
    if (cur === 0) return
    const hitDays = Number(m.hitDays) || 0
    const imp = Number(m.importance) || 0
    const t2 = { ...TIER_GROW.tier2, ...(g.tier2 || {}) }
    const t3 = { ...TIER_GROW.tier3, ...(g.tier3 || {}) }
    if (cur < 3 && hitDays >= (Number(t3.hitDays) || 10) && imp >= (Number(t3.imp) || 0.75)) m.tier = 3
    else if (cur < 2 && hitDays >= (Number(t2.hitDays) || 5) && imp >= (Number(t2.imp) || 0.6)) m.tier = 2
  }
  /**
   * 真正交给她看的才算想起过，否则没用上的记忆也会越记越牢。
   * 联想带出来的条目**也算想起**（用户要的就是这个：联想出来的记忆也会加深），
   * 但强度打折：`assocPerHitDay`（默认 2）次联想才折算成「想起来一天」，
   * 而且联想的那次不直接涨 importance —— 只有攒出一天来才走 growTier。
   */
  function touch(hits) {
    if (!hits.length) return
    const s = load()
    const items = new Map<string, any>((s.items || []).map((x) => [x.id, x]))
    const gists = new Map<string, any>((s.gists || []).map((x) => [x.id, x]))
    const grow = getConfig().memory?.tierGrow || {}
    // 几次联想折算一天。配 0 或关掉升档就当没有这个机制。
    const assocPerDay = Math.max(1, Math.round(Number(grow.assocPerHitDay) || 2))
    // hitDays 不只是升档门槛，retention() 还拿它算「记多牢」（strength 在 10 就饱和）。
    // 联想也能加 hitDays，等于让常被联想的记忆更抗遗忘——这是「加深」想要的效果，
    // 但要封顶，否则噪声记忆会赖着不走。retention 那边本来就是 min(10, hitDays)，
    // 这里再兜一个绝对值上限，保证联想怎么加都不会把记忆变成永不遗忘。
    const hitDaysCap = 40
    const today = new Date().toDateString()
    /**
     * 记「想起来一天」。同一个自然日只算一次，**只看 lastHitDay**。
     * 不能用 lastHit 判断：它在上一步已经刷成现在了，拿它比日期永远相等。
     * 也不能给老数据做「lastHit 是今天就算过了」的兜底——第一次联想就会把 lastHit 刷成今天，
     * 第二次就会被误判成「今天算过了」，导致 hitDays 永远不涨（踩过这个坑）。
     * 老数据缺 lastHitDay 就当作「今天还没算」，最坏只会多算一天，可以接受。
     */
    const countDay = (m) => {
      if (m.lastHitDay === today) return false
      m.lastHitDay = today
      m.hitDays = Math.min(hitDaysCap, (m.hitDays || 0) + 1)
      return true
    }
    for (const h of hits) {
      const m = (h.it.kind === 'gist' ? gists : items).get(h.it.id)
      if (!m) continue
      m.hits = (m.hits || 0) + 1
      m.lastHit = Date.now()
      if (h.assocOf) {
        // 联想出来的也算想起，但比直接命中轻：攒够 assocPerDay 次折算「想起来一天」。
        // 攒够但今天已经算过一天时**不清零、封顶在 assocPerDay**——留到跨天再折算。
        // 否则同一天被反复联想会把计数反复清掉，永远折算不出一天；不清零又会无限累积，
        // 所以封顶。结果是「一天最多折算一天」，和直接命中的口径一致。
        //
        // ⚠️ 用 assocSeen 而不是 assocHits：库里有一批旧模块（memory-constellation）留下的
        // `assocHits=1` + `assocDay/assocLast`。旧字段语义是「被联想过几次」，
        // 直接读过来会被当成「已经攒了 1 次」，下一次联想就白捡一天、多涨档。
        // 换个新名字，旧数据一律从 0 起算，干净。
        const seen = Number(m.assocSeen) || 0
        m.assocSeen = Math.min(assocPerDay, seen + 1)
        if (m.assocSeen >= assocPerDay && countDay(m)) {
          m.assocSeen = 0
          growTier(m, grow)
        }
        continue
      }
      // 直接命中：同一自然日只算一天
      countDay(m)
      if (h.it.kind === 'gist') continue
      growTier(m, grow)
    }
    // 关联强化必须限数量：每次召回最多给 ASSOC_RECALL_LIMIT 条边加，而且要同一条边走过 ASSOC_BUMP_EVERY 次才 +ASSOC_BUMP。
    // 不加限制的话，网络一密就全体普涨，importance 也跟着涨。
    const bumped = new Set()
    const map = s.assoc && typeof s.assoc === 'object' ? s.assoc : {}
    for (const h of hits) {
      const from = String(h.assocOf || '')
      const to = String(h.it.id || '')
      if (!from || !to) continue
      if (bumped.size >= ASSOC_RECALL_LIMIT) break
      const key = from < to ? `${from}|${to}` : `${to}|${from}`
      if (bumped.has(key)) continue
      bumped.add(key)
      // 边是双向存的，两边都要更新，否则下次收拾时会被判成单向引用
      for (const [a, b] of [[from, to], [to, from]]) {
        const list = Array.isArray(map[a]) ? map[a] : null
        if (!list) continue
        const edge = list.find((e) => (Array.isArray(e) ? String(e[0]) : String(e?.id || '')) === b)
        if (!Array.isArray(edge)) continue
        // 计数放在边的第三位，每条边自己数，互不影响
        edge[2] = (Number(edge[2]) || 0) + 1
        if (edge[2] % ASSOC_BUMP_EVERY === 0) edge[1] = Math.min(1, Math.round(((Number(edge[1]) || 0) + ASSOC_BUMP) * 1000) / 1000)
      }
    }
    // touch 只改命中计数和边权，不动索引，所以走 storage.save 跳过整份 save() 的重活。
    // 但 assoc 边必须在这里也收拾一遍：记忆可能刚被删掉/标失效，残留的脏边不清理会一直存着
    // （save() 里的 cleanAssocMap 这条路径不会被执行到）。
    s.assoc = cleanAssocMap(s.assoc, s.items)
    storage.save(s)
  }
  function recall(query, { about, limit, where = '', context = '', onlyAbout, preferPersonal, requireAbout, shown = true, groupChatId = '', includeGroup = false, excludeAbout = '', vectorHits, period } : RecallOptions = {}) {
    const max = limit ?? getConfig().memory.recallCount
    const prefer = (preferPersonal ?? (getConfig().memory?.preferPersonal !== false)) && !EVENT_QUERY.test(String(query || ''))
    const agreementQuery = AGREEMENT_QUERY.test(String(query || ''))
    // 问「约定/说好」时多取一些候选，避免明确的约定被大量日记/事件挤出候选集
    // ⚠️ 给联想留配额：联想条目和直接命中混在一起返回，如果 take 只取 max 条，
    // 直接命中会把名额占满，联想永远进不来（实测：带向量命中时 hop 恒为 0，
    // 不带向量命中时反而偶尔能挤进 1 条——正是「候选越多、联想越看不见」的怪现象）。
    const memCfgNum = getConfig().memory
    const assocQuota = memCfgNum.assoc?.enabled !== false && memCfgNum.vector?.enabled !== false
      ? Math.max(0, Number(memCfgNum.assoc?.recall) || 3) : 0
    const take = prefer ? (agreementQuery ? 500 : Math.max(max, 1) * 4) : max + assocQuota
    const pick = (list) => {
      // 联想条目在 search() 里是追加到末尾的（分数已经被跳数折扣压低），
      // 直接命中可能有几十条，单纯 slice 会把联想全部丢掉（实测 hopDist 有 2+1 条，
      // 但 pick 后一条不剩）。所以分两段取：直接命中取 max 条，联想单独取 assocQuota 条。
      const order = (arr) => {
        if (agreementQuery) {
          const agreements = arr.filter((h) => isAgreementMemory(h.it))
          const personal = arr.filter((h) => isPersonalMemory(h.it) && !isAgreementMemory(h.it))
          const other = arr.filter((h) => !isPersonalMemory(h.it))
          return [...agreements, ...personal, ...other]
        }
        const personal = arr.filter((h) => isPersonalMemory(h.it))
        const other = arr.filter((h) => !isPersonalMemory(h.it))
        return [...personal, ...other]
      }
      const direct = list.filter((h) => !h.assocHop)
      const assoc = list.filter((h) => h.assocHop)
      const head = (prefer ? order(direct) : direct).slice(0, max)
      // 没有直接命中就没有联想起点（联想是从直接命中往外扩散出来的）：
      // recallCount=0 时交付必须为空，否则会出现「一条都没直接想起，却给了 4 条联想」。
      const tail = head.length ? assoc.slice(0, assocQuota) : []
      return [...head, ...tail]
    }
    const id = String(where).split('（')[0]
    const room = roomOf(id)
    if (!room && /^(private|group|channel):/.test(id)) return []
    const ownerPrivate = isOwnerRoom(getConfig(), id)
    const excluded = [...(Array.isArray(excludeAbout) ? excludeAbout : excludeAbout ? [excludeAbout] : []), ...(!ownerPrivate ? ownersForRoom(getConfig(), id) : [])]
    // F1：社交场景（群聊 / 非主人私聊）统一加来源可见性，只保留当前聊天产生的普通记忆；
    // 主人私聊（ownerPrivate）保持可以看全部。where 不是真实聊天 id 的内部调用按主人视角处理（向后兼容）。
    const socialScope = Boolean(room) && !ownerPrivate
    const cfg = getConfig()
    const receivesShared = room && receivesGroupMemory(cfg, id)
    const sharedSource = (item) => {
      const source = roomOf(item.chatId)
      return receivesShared && source && item.scope === 'group' &&
        item.personaId && item.personaId === personaNow(cfg) &&
        item.selfId && item.selfId === deps.accountSelfId?.(source.botId, source.platform) &&
        authorizedGroup(cfg, source.platform, source.botId, source.id)
    }
    // assoc 必须显式传进去：只传 assocLimit/assocHops 的话，用户把「记忆联想」关掉
    // （或向量检索关掉）之后，库里已经建好的边照样会被走一遍——开关形同虚设。
    // 库里存着的 assoc 边是「建过边」的历史，不代表现在还想用。
    const memoryCfg = getConfig().memory
    const assocOn = memoryCfg.assoc?.enabled !== false && memoryCfg.vector?.enabled !== false && memoryCfg.enabled !== false
    // beta 侧新增：minRelevance 门槛、preferPersonal 偏好、显式 period（工具/面板定点查时不再猜时间）
    const options = { minRelevance: getConfig().memory.recallMinRelevance ?? 0, allowAboutOnly: agreementQuery, preferPersonal: prefer, period: period ?? pastWindow(query, Date.now(), memoryCfg.recallTriggers), about, onlyAbout, requireAbout, gistChatId: (isPrivateRoom(id) || isSharedRoom(id)) && (!isSharedRoom(id) || getConfig().memory.groupMemory !== false) ? id : '', accountRoom: room ? id : '', sharedSource: room ? sharedSource : undefined, ownerScope: !socialScope, scopeChatId: socialScope ? id : '', groupChatId: getConfig().memory.groupMemory !== false && id === groupChatId && isSharedRoom(id) ? id : '', includeGroup: getConfig().memory.groupMemory !== false && receivesShared, excludeAbout: excluded, rrf: getConfig().memory.searchRrf !== false, assoc: assocOn, assocLimit: memoryCfg.assoc?.recall ?? ASSOC_RECALL_LIMIT, assocHops: memoryCfg.assoc?.hops ?? ASSOC_HOPS, assocHopDecay: memoryCfg.assoc?.hopDecay ?? ASSOC_HOP_DECAY, assocMap: assocOn ? (load().assoc || null) : null }
    const idx = index()
    // 查询结束到真正回忆之间，记忆可能刚被改写、忘掉或关闭向量检索。
    const valid = Array.isArray(vectorHits) && vectorHits.length && vector && typeof vector.validIds === 'function' ? new Set(vector.validIds(idx.docs.map((d) => d.it))) : null
    const currentHits = valid ? vectorHits.filter((h) => valid.has(h.id)) : []
    let hits = pick(search(idx, query, { ...options, limit: take, vectorHits: currentHits }))
    // 这一句没想起几条（「嗯嗯」「然后呢」）：用上一句再找找，分数打折
    if (context && hits.length < max) {
      const have = new Set(hits.map((h) => h.it.id))
      for (const h of pick(search(index(), context, { ...options, limit: take, minScore: 0.5 }))) {
        if (hits.length >= max) break
        if (!have.has(h.it.id) && h.relevance * 0.6 >= options.minRelevance) {
          hits.push({ ...h, score: h.score * 0.6, relevance: h.relevance * 0.6, why: [...(h.why || []), '（上一句）'] })
          have.add(h.it.id)
        }
      }
    }
    recallLog.unshift({ at: Date.now(), where, query: String(query).slice(0, 120), hits: hits.map((h) => ({ id: h.it.id, text: h.it.text, score: Number(h.score.toFixed(2)), why: h.why || [] })) })
    recallLog.length = Math.min(recallLog.length, RECALL_KEEP)
    saveRecalls()
    if (shown) touch(hits)
    return hits
  }
  /** 工具/面板用：先多取候选，再按配置重排，最后截到调用方要的条数。 */
  async function recallAsync(query, opts : RecallAsyncOptions = {}) {
    const version = currentForgetVersion()
    const cfg = getConfig().memory
    const limit = Math.max(1, Number(opts.limit) || cfg.recallCount || 6)
    const candidateLimit = cfg.rerank?.enabled ? Math.max(limit, Math.min(50, Number(cfg.rerank.topN) || 20)) : limit
    let hits = recall(query, { ...opts, limit: candidateLimit, shown: false })
    if (cfg.rerank?.enabled) {
      try { hits = await reranker.rank(query, hits) } catch (error) { log.debug('重排失败，保留原顺序：', error.message) }
    }
    if (version !== currentForgetVersion()) return []
    const current = new Set(index().docs.map((d) => d.it.id))
    hits = hits.filter((h) => current.has(h.it.id)).slice(0, limit)
    touch(hits)
    return hits
  }
  /** 只查已同步且文字没变的记忆，查询失败就沿用原来的关键词回忆。 */
  async function vectorHits(query, { respectForget = false } : VectorHitsOptions = {}) {
    const q = String(query || '').trim()
    if (!getConfig().memory.enabled || !getConfig().memory.vector?.enabled || !q || (respectForget && parseMemoryCommand(q)?.action === 'forget')) return []
    try {
      // validIds 返回 id 数组（本地版和在线版都是），这里判空用测得的条数，
      // 两种实现都不会再因为「Set 没有 length」而把语义检索整条路径短路掉。
      const ids = vector.validIds(index().docs.map((d) => d.it))
      const total = Array.isArray(ids) ? ids.length : (ids && ids.size) || 0
      if (!total) return []
      const vec = await vector.queryVector(q)
      if (!vec) return []
      // beta 侧改法更好：可见性和相关度统一由 search 判定（不再硬写 0.55 阈值）
      return vector.search(vec, ids, ids.length)
    } catch (error) {
      log.debug?.('向量查询失败，暂时使用关键词检索')
      return []
    }
  }
  // ---------- 向量联想：按意思给记忆建边 ----------
  // 官方的 related 边靠关键词，而且把 event / diary 全排除了（用户数据里一条都没建出来）。
  // 这里用本地向量给**可见性相同**的条目按余弦建边，存成 assoc: [[id, weight, walkCount]]。
  // 建边只花本地算力，不调模型、不发网络请求。
  const ASSOC_MAX_POOL = 900
  let assocRunning = false
  /**
   * 建联想边。纯本地点积，不调模型、不发网络请求。
   * 必须和 related 一样遵守可见性：只在同一个 chatId / about / scope / status 的桶里连边，
   * 否则群友的私事会被拉进主人的私聊。
   * 分桶计算，每算一批让出事件循环，别把聊天卡住。
   */
  async function buildAssoc() {
    if (assocRunning) return { ok: false, message: '正在建边' }
    const cfg = getConfig().memory
    if (!cfg.enabled || !cfg.vector?.enabled) return { ok: false, message: '向量检索没开' }
    if (cfg.assoc?.enabled === false) return { ok: false, message: '联想关着' }
    if (!vector || typeof vector.all !== 'function') return { ok: false, message: '当前向量实现不支持联想' }
    const minSim = Number(cfg.assoc?.minSim) || ASSOC_MIN_SIM
    const perNode = Math.max(1, Math.min(8, Number(cfg.assoc?.limit) || ASSOC_LIMIT))
    const s = load()
    const live = s.items.filter((m) => isCurrent(m) && m.kind !== 'seen' && String(m.text || '').trim())
    let vectors
    try { vectors = vector.all() } catch (error) { return { ok: false, message: error.message } }
    if (!vectors || !vectors.size) return { ok: false, message: '还没有向量' }
    const sig = assocSignature(live, vectors.keys())
    if ((s.assocSig || '') === sig && s.assoc && Object.keys(s.assoc).length) return { ok: true, skipped: true }
    assocRunning = true
    try {
      // 大库保护：只给最近的 ASSOC_MAX_POOL 条建边，按重要性 + 时间挑
      const pool = live
        .filter((m) => vectors.has(String(m.id)))
        .sort((a, b) => (Number(b.importance) || 0) - (Number(a.importance) || 0) || (Number(b.at) || 0) - (Number(a.at) || 0))
        .slice(0, ASSOC_MAX_POOL)
      const buckets = new Map()
      for (const m of pool) {
        const key = JSON.stringify([m.chatId || '', m.about || '', m.scope || '', m.status || 'fact'])
        if (!buckets.has(key)) buckets.set(key, [])
        buckets.get(key).push(m)
      }
      const edges = new Map() // id -> Map(otherId -> weight)
      const put = (a, b, w) => {
        if (!edges.has(a)) edges.set(a, new Map())
        if (!edges.has(b)) edges.set(b, new Map())
        edges.get(a).set(b, Math.max(edges.get(a).get(b) || 0, w))
        edges.get(b).set(a, Math.max(edges.get(b).get(a) || 0, w))
      }
      for (const bucket of buckets.values()) {
        if (bucket.length < 2) continue
        for (let i = 0; i < bucket.length; i += 1) {
          const va = vectors.get(String(bucket[i].id))
          if (!va) continue
          for (let j = i + 1; j < bucket.length; j += 1) {
            const vb = vectors.get(String(bucket[j].id))
            if (!vb || va.length !== vb.length) continue
            let dot = 0
            for (let d = 0; d < va.length; d += 1) dot += va[d] * vb[d]
            if (dot < minSim) continue
            put(String(bucket[i].id), String(bucket[j].id), Math.round(dot * 1000) / 1000)
          }
        }
        // 每算完一个桶让出一次事件循环：大库（900 条一个桶）单桶就要跑 40 万次点积，
        // 一口气算完会把聊天卡住；分批后主线程最长阻塞约几十毫秒。
        await new Promise((r) => setImmediate(r))
      }
      // 每条只留最像的 perNode 条；保留原来的走边计数，重算时不清零
      const next = load()
      const old = next.assoc && typeof next.assoc === 'object' ? next.assoc : {}
      const built: Record<string, any> = {}
      for (const [id, near] of edges) {
        const walks = new Map((Array.isArray(old[id]) ? old[id] : []).map((e) => [Array.isArray(e) ? String(e[0]) : String(e?.id || ''), Math.max(0, Math.round(Number(Array.isArray(e) ? e[2] : e?.count) || 0))]))
        built[id] = [...near.entries()].sort((a, b) => b[1] - a[1]).slice(0, perNode).map(([other, w]) => [other, w, walks.get(other) || 0])
      }
      const cleaned = cleanAssocMap(built, next.items, perNode)
      const changed = JSON.stringify(old) !== JSON.stringify(cleaned)
      next.assoc = cleaned
      next.assocSig = sig
      next.assocBuiltAt = Date.now()
      if (changed) next.rev = (next.rev || 0) + 1
      save(next)
      const pairs = Object.values(cleaned).reduce((n, list) => n + list.length, 0) / 2
      if (changed) log.debug?.(`[记忆联想] 建好 ${cleaned ? Object.keys(cleaned).length : 0} 个节点、${Math.round(pairs)} 条关联边`)
      return { ok: true, changed, nodes: Object.keys(cleaned).length, pairs: Math.round(pairs) }
    } catch (error) {
      log.debug?.('记忆联想建边失败：' + error.message)
      return { ok: false, message: error.message }
    } finally {
      assocRunning = false
    }
  }
  return { recallLog, saveRecalls, touch, recall, recallAsync, vectorHits, buildAssoc }
}
