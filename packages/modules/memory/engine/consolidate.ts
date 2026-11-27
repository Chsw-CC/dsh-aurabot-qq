import { isPrivateRoom, isGroupRoom } from '../../../../src/core/bot/room.ts'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { shouldDeferBackground } from '../../../../src/core/llm/usage/offpeak.ts'
import { selfName } from '../../../../src/persona/personas.ts'
import { isFactTier, isPermanentTier } from './query/rules.ts'
import type { ConsolidateOptions } from './types.ts'
import { isCurrent, shouldForget, RETENTION_BASE, COMPRESS } from './query/query.ts'

export const EXTRACT_LIMIT = 12

export interface ConsolidationState {
  forgetVersion(): number
  closed(): boolean
  begin(): void
  commit(): void
  end(): void
}

import { createExtraction } from './extract.ts'
import { createCompression } from './compress.ts'
export function createConsolidation(deps: Record<string, any>, shared: ConsolidationState) {
  const { isSelf, hintCache, vector, storage, load, save, index, remembers, rememberedItem, rememberedRow, canProfile, profileKey, add, update, invalidateProfile, revise, invalidate, buildAssoc, styleOf, setStyle, personTags, putRelation, chats, gists, viaOf, buildProfile, reflect, list, generate, getConfig, hub, log, selfIds } = deps
  const shortTermFresh = (state, now?) => deps.shortTermFresh(state, now)
  const updateShortTerms = (...args) => deps.updateShortTerms(...args)
  const { extractLines } = createExtraction({ shared, isSelf, load, save, remembers, rememberedItem, rememberedRow, canProfile, add, update, revise, invalidate, personTags, putRelation, reflect, generate, getConfig, hub, log, selfIds, dayKey: (...args) => dayKey(...args) })
  function dayKey(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  const EXTRACT_LINES = 80 // 每次给模型最多多少行
  const EXTRACT_WINDOW = 240 // 每段流水按聊天分组；完成后才推进整段的行号
  const BAD_BATCH_LIMIT = 3 // 同一批连续几次提炼不出来就跳过，别让它卡住后面的记忆

  // 只累计同一批连续的格式错误。旧版数字混入过网络错误，不用它决定是否跳过。
  function recordBatchFailure(key, result) {
    const state = load()
    const previous = state.badBatches?.[key]
    if (!result.formatError) {
      if (previous !== undefined) { delete state.badBatches[key]; save(state) }
      throw new Error(result.message || '提炼记忆失败')
    }
    const streak = (previous?.formatErrors || 0) + 1
    if (streak < BAD_BATCH_LIMIT) {
      state.badBatches ??= {}
      state.badBatches[key] = { formatErrors: streak }
      save(state)
      throw new Error(result.message)
    }
    return streak // 调用方和进度一起清掉计数
  }


  // 提炼调度排序：私聊优先，其次积压少的小群，再按最久没发言的。谁也不能把一次 tick 的
  // 12 批全吃光——否则一个活跃千人群的流水会永远挡在私聊前面（#31 / issue #376）。
  function extractRank(chatId, pendingLines, lastAt = 0) {
    return [isPrivateRoom(String(chatId)) ? 0 : 1, Number(pendingLines) || 0, Number(lastAt) || 0, String(chatId)]
  }
  function compareExtractRank(a, b) {
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]
    return a[3].localeCompare(b[3])
  }

  function isIdleDone(progress, i) { return (progress?.idle || []).some(([start, end]) => i >= start && i < end) }
  function markIdle(progress, indices) {
    const ranges = [...(progress.idle || []), ...indices.map((i) => [i, i + 1])].sort((a, b) => a[0] - b[0])
    const merged = []
    for (const [start, end] of ranges) {
      if (end <= (progress.offset || 0)) continue
      const last = merged.at(-1)
      if (last && start <= last[1]) last[1] = Math.max(last[1], end)
      else merged.push([Math.max(start, progress.offset || 0), end])
    }
    return merged
  }

  function extractionStale(day, indices, version) {
    if (version !== shared.forgetVersion()) return true
    const current = hub.chatLogOf(day)
    return indices.some((i) => current[i]?.forgottenAt)
  }

  let batchBlocked = false
  function takeBatch(kind = 'extract') {
    const s = load()
    const today = dayKey()
    const used = s.extractBatches?.day === today ? s.extractBatches.count : 0
    const gistUsed = s.gistBatches?.day === today ? s.gistBatches.count : 0
    const cfg = getConfig().memory
    if (used >= (cfg.extractDailyBatches ?? 24) || (kind === 'gist' && gistUsed >= (cfg.gistDailyBatches ?? 6))) {
      batchBlocked = true
      return false
    }
    s.extractBatches = { day: today, count: used + 1 }
    if (kind === 'gist') s.gistBatches = { day: today, count: gistUsed + 1 }
    save(s)
    return true
  }

  const digest = (value) => createHash('sha256').update(JSON.stringify(value) ?? 'null').digest('hex')
  function deleteLogAndProgress(day) {
    if (shared.closed()) return false
    hub.deleteChatLog(day)
    if ((hub.chatLogDays() || []).includes(day)) return false
    const state = load()
    if (state.processed) delete state.processed[day]
    if (state.gistDone) delete state.gistDone[day]
    if (state.gistParts) delete state.gistParts[day]
    save(state)
    return true
  }
  function chatSignature(rows) {
    const { owners, ownerName } = getConfig()
    return digest({ rows, owners, ownerName, self: selfIds(), selfName: selfName(getConfig()) })
  }
  function currentChat(day, chatId, signature, version) {
    return getConfig().memory.gistEnabled !== false && version === shared.forgetVersion() && chatSignature(hub.chatLogOf(day).filter((l) => l.chatId === chatId)) === signature
  }

  const { safeGistText, compressChatlog, compressOld, refreshProfiles, compressDetails } = createCompression({ shared, load, save, rememberedItem, rememberedRow, add, invalidateProfile, gists, viaOf, buildProfile, generate, getConfig, log, EXTRACT_LINES, takeBatch, digest, chatSignature, currentChat })
  let busy = false
  let failures = 0
  let retryAt = 0
  // 峰谷省钱：同一种推迟只记一次日志，免得每分钟/每次整理都刷屏
  let consolidateDeferLogged = false
  let idleDeferLogged = false
  let vectorDeferLogged = false
  let turnYieldLogged = false

  /**
   * 她正在跟人说话（聊天/工具回合进行中）：后台提炼要让路。
   *
   * issue #376：空闲提炼单轮最多连发 12 次模型调用，和交互回合抢同一个端点，实测把她的一轮
   * 卡到六分钟不出字，用户只看到「她不说话了」。这里在每批模型调用前问一次 hub，
   * 有回合在跑就立刻收手；已完成的批次已 checkpoint，下一轮 tick 从断点继续，不丢进度。
   */
  function turnInProgress() {
    try { return hub?.busy?.() === true } catch { return false }
  }
  function noteTurnYield() {
    if (!turnYieldLogged) {
      log.debug?.('她有回合正在进行：后台提炼先让路，等空闲再继续（进度已保存，不会丢）')
      turnYieldLogged = true
    }
  }

  /**
   * 整理临时记忆。
   * @param {{includeToday?:boolean, background?:boolean}} o includeToday：连今天的也提炼（手动整理时），但今天的流水不删（写日记还要用）；
   *   background：这是后台定时整理，有回合在跑时让路。手动整理（面板/命令）传 false，人已经点了就得跑完。
   */
  async function consolidate(o : ConsolidateOptions = {}) {
    if (busy) return { ok: false, message: '正在整理中' }
    busy = true
    const today = dayKey()
    const startedAt = Date.now()
    let added = 0
    let insights = 0
    let days = 0
    let profiles = 0
    let batches = 0
    let budgetExhausted = false
    let compressionPending = false
    batchBlocked = false
    try {
      await hub?.refreshFriends?.()
      for (const day of hub.chatLogDays()) {
        if (day > today || (day === today && !o.includeToday)) continue
        const snapshotVersion = shared.forgetVersion()
        const all = structuredClone(hub.chatLogOf(day))
        const saved = (load().processed || {})[day]
        // 旧版只记全天行数，无法知道其中哪些内容被跳过；保守地从头补提炼。
        let done = saved && typeof saved === 'object' ? saved.offset : 0
        let progress = saved && typeof saved === 'object' ? saved : 0
        if (saved != null && typeof saved !== 'object') log.info(`${day}：旧版整理进度无法区分漏掉的内容，从头补提炼`)
        while (done < all.length) {
          // 记录每个聊天已完成的批次，失败后不重复提炼。
          if (typeof progress === 'number' || progress.end <= progress.offset) progress = { offset: done, end: Math.min(all.length, done + EXTRACT_WINDOW), chats: {}, idle: progress?.idle || [] }
          const byChat = new Map()
          for (let i = progress.offset; i < progress.end; i++) {
            const l = all[i]
            if (String(l.chatId).startsWith('system:')) continue
            if (!byChat.has(l.chatId)) byChat.set(l.chatId, [])
            byChat.get(l.chatId).push({ line: l, index: i })
          }
          let stopped = false
          // 同一窗口里也按来源优先级排队：私聊、小群先，别让窗口开头的大群把整轮预算吃光。
          const byChatOrdered = [...byChat.entries()].sort((a, b) => compareExtractRank(
            extractRank(a[0], a[1].length, a[1].at(-1)?.line?.t),
            extractRank(b[0], b[1].length, b[1].at(-1)?.line?.t),
          ))
          for (const [chatId, lines] of byChatOrdered) {
            let n = progress.chats[chatId] || 0
            while (n < lines.length) {
              if (snapshotVersion !== shared.forgetVersion()) throw new Error('聊天中有新的忘记请求，稍后重新提炼')
              while (n < lines.length && (lines[n].line.forgottenAt || isIdleDone(progress, lines[n].index))) n++
              if (n >= lines.length) break
              if (batches >= EXTRACT_LIMIT) { stopped = true; break }
              // issue #376：她正在回话/跑工具时先让路，别抢同一个模型端点把她的一轮挤死。
              if (o.background && turnInProgress()) { noteTurnYield(); stopped = true; break }
              if (!takeBatch()) { stopped = true; budgetExhausted = true; break }
              const part = []
              let end = n
              while (end < lines.length && part.length < EXTRACT_LINES) {
                const entry = lines[end]
                if (!entry.line.forgottenAt && !isIdleDone(progress, entry.index)) part.push(entry)
                end++
              }
              const version = shared.forgetVersion()
              const key = `${day}:${chatId}:${part[0].index}`
              const r = await extractLines(chatId, part.map((x) => x.line), () => {
                if (extractionStale(day, part.filter((x) => !x.line.forgottenAt).map((x) => x.index), version)) throw new Error('聊天中有新的忘记请求，稍后重新提炼')
                const s = load()
                if (s.badBatches) delete s.badBatches[key]
                s.processed = s.processed || {}
                s.processed[day] = { ...progress, chats: { ...progress.chats, [chatId]: end } }
                save(s)
              })
              if (!r.ok) {
                // 只跳过模型答非所问的；断网、上游出错等恢复了还要接着提炼
                const fails = recordBatchFailure(key, r)
                log.warn(`${chatId} 第 ${n} 行起的 ${part.length} 行连续 ${fails} 次提炼不出来，跳过（流水还在）`)
                const s = load()
                if (s.badBatches) delete s.badBatches[key]
                s.processed = s.processed || {}
                s.processed[day] = { ...progress, chats: { ...progress.chats, [chatId]: end } }
                save(s)
              }
              added += r.added || 0
              insights += r.insights ? 1 : 0
              batches++
              n = end
              progress.chats[chatId] = n
            }
            if (stopped) break
          }
          if (stopped) break
          done = progress.end
          progress = { offset: done, end: done, chats: {}, idle: markIdle({ ...progress, offset: done }, []) }
          const s = load()
          s.processed = s.processed || {}
          s.processed[day] = progress
          save(s)
        }
        // 只在整天处理完且流水未变化时清理；压缩失败或预算不足就留到下次。
        const keepDays = Number(getConfig().memory.keepChatlogDays)
        const expire = keepDays >= 0 && day < dayKey(new Date(Date.now() - keepDays * 86400_000))
        if (day < today && done === all.length && digest(hub.chatLogOf(day)) === digest(all) && (keepDays === 0 || expire)) {
          const ready = getConfig().memory.gistEnabled === false || await compressChatlog(day, all)
          if (!ready || digest(hub.chatLogOf(day)) !== digest(all) || !deleteLogAndProgress(day)) {
            compressionPending = true
            if (batchBlocked) budgetExhausted = true
          }
        }
        days++
        if (batches >= EXTRACT_LIMIT || budgetExhausted || compressionPending) break
      }
      if (!await compressOld()) {
        compressionPending = true
        if (batchBlocked) budgetExhausted = true
      }
      // 峰谷省钱：提炼（extraction）照常跑，不然聊天流水会过期；人物档案/说话风格/重复合并/
      // 记忆压缩这些额外模型调用推迟到谷时整理再补。
      const deferExtra = shouldDeferBackground(getConfig())
      if (!deferExtra) {
        consolidateDeferLogged = false
        if (days) await learnSelfStyle()
        profiles = await refreshProfiles(startedAt)
        // 先合并（内部 load→改→save），再重新读快照，否则下面那次 save(s) 会把合并结果覆盖回旧数据
        try { await mergeGroups() } catch (error) { log.warn('合并记忆出错：', error.message) }
      } else if (!consolidateDeferLogged) {
        log.info('峰时：人物档案 / 说话风格 / 重复记忆合并 / 记忆压缩推迟到谷时再整理')
        consolidateDeferLogged = true
      }
      // 细节淡化 → 长期印象（A；每次整理最多 COMPRESS.maxCallsPerRun 次模型调用）
      // 峰时 compressDetails() 内部会直接返回 deferred，不花调用。
      let compressed = 0
      try { const cr = await compressDetails(); compressed = cr.created } catch (error) { log.warn('压缩记忆出错：', error.message) }
      const s = load()
      // 遗忘：不重要、很久没被想起的自动记忆清掉，记忆库不会越堆越乱
      const before = s.items.length
      for (const [qq, state] of Object.entries(s.shortTerm || {})) if (!shortTermFresh(state)) delete s.shortTerm[qq]
      // 我们的版本带 retentionBase（「忘得多快」）：遗忘速度按配置的基数算
      s.items = s.items.filter((m) => isCurrent(m) && Number.isInteger(m.tier) && Number(m.tier) >= 0 && Number(m.tier) <= 3 ? true : !shouldForget(m, Date.now(), getConfig().memory.eventExpireDays ?? 90, getConfig().memory.retentionBase ?? RETENTION_BASE))
      const forgot = before - s.items.length
      if (forgot) s.rev = (s.rev || 0) + 1
      s.lastConsolidate = { day: today, at: Date.now(), added, insights, days, forgot, profiles, compressed, deferred: deferExtra }
      save(s)
      log.info(`整理临时记忆：处理了 ${days} 天，新增或更新 ${added} 条长期记忆，更新了 ${insights} 份相处经验、${profiles} 份人物小档案${forgot ? `，忘掉 ${forgot} 条不重要的旧记忆` : ''}${compressed ? `，压缩出 ${compressed} 条长期印象` : ''}`)
      return { ok: true, added, insights, days, forgot, profiles, compressed, budgetExhausted, incomplete: batches >= EXTRACT_LIMIT || compressionPending, message: `整理好了：新增或更新 ${added} 条记忆，更新 ${insights} 份相处经验、${profiles} 份人物小档案${forgot ? `，忘掉 ${forgot} 条旧的` : ''}${compressed ? `，压缩出 ${compressed} 条长期印象` : ''}` }
    } catch (error) {
      log.warn('整理临时记忆失败：', error.message)
      return { ok: false, message: error.message }
    } finally {
      hintCache.tail = null
      busy = false
    }
  }

  /**
   * 按人整组合并：同一个人名下的重复条目交给模型判断，是同一件事就并成一条。
   * 只并 importance 低的；约定/边界这类（>= 0.85）只加不并。默认关（memory.mergeGroups）。
   */
  async function mergeGroups() {
    const version = shared.forgetVersion()
    const cfg = getConfig()
    if (!cfg.memory?.mergeGroups) return { groups: 0, calls: 0, merged: 0 }
    const list = load().items.filter((m) => rememberedItem(m) && isCurrent(m) && m.kind !== 'seen' && m.source !== 'abstract')
    const by = new Map()
    for (const m of list) {
      // F5：按「可见性来源」分组再交给模型合并。普通记忆带上 chatId（没有来源的旧数据单独一组），
      // 群公共记忆本来就有自己的群隔离；这样模型改写后的文本不会跨聊天/跨可见范围串。
      const k = m.scope === 'group'
        ? `group:${m.chatId}:${m.status || 'fact'}`
        : `${m.chatId || '(无来源)'}:${m.about || '(通用)'}:${m.status || 'fact'}`
      if (!by.has(k)) by.set(k, [])
      by.get(k).push(m)
    }
    let groups = 0, calls = 0, merged = 0
    for (const [who, items] of by) {
      const soft = items.filter((m) => !isFactTier(m.tier) && !isPermanentTier(m.tier) && (Number(m.importance) || 0) < 0.85)
      if (soft.length < 4) continue
      groups++
      try {
        const out = await generate({
          module: 'memory', usageTask: '合并相似记忆',
          cfg,
          system: `你是「${selfName(getConfig())}」。下面是同一个人名下的一些记忆条目，看有没有说的是同一件事、可以并成一条的。只并「确实是同一件事」的，拿不准就不要并；合并后的说法要保留原意，别添加没写过的东西。只输出 JSON：{"merges":[{"ids":[编号...],"text":"合并后的一句话"}]}，没有可并的就输出 {"merges":[]}。`,
          text: soft.map((m) => `#${m.id} ${m.text}`).join('\n'),
          maxTokens: 1200,
          temperature: 0.2,
        })
        calls++
        if (version !== shared.forgetVersion()) return { groups, calls, merged }
        const hit = String(out || '').match(/\{[\s\S]*\}/)
        let plan = { merges: [] }
        try { plan = hit ? JSON.parse(hit[0]) : { merges: [] } } catch (error) { log.debug?.(`合并 ${who}：模型输出不是合法 JSON，跳过`); continue }
        const arr = Array.isArray(plan.merges) ? plan.merges : []
        if (!arr.length) continue
        const s = load()
        for (const g of arr) {
          const ids = (g.ids || []).map(String)
          const text = String(g.text || '').trim()
          if (ids.length < 2 || !text) continue
          // 模型给的编号只认这一组里低权重的：别把约定或别人的记忆并进来
          const allowed = new Set(soft.map((x) => String(x.id)))
          const members = s.items.filter((m) => ids.includes(String(m.id)) && allowed.has(String(m.id)) && isCurrent(m))
          if (members.length < 2) continue
          const keep = members.reduce((a, b) => ((Number(a.importance) || 0) >= (Number(b.importance) || 0) ? a : b))
          keep.text = text
          keep.mergedAt = Date.now()
          keep.mergedFrom = (keep.mergedFrom || 0) + members.length
          for (const m of members) { if (m !== keep) { m.invalidAt = Date.now(); m.validUntil = m.invalidAt; merged++ } }
        }
        save(s)
      } catch (error) { log.warn(`合并 ${who} 的记忆失败：`, error.message) }
    }
    if (groups) log.info(`记忆合并：看了 ${groups} 组、调了 ${calls} 次模型，并掉 ${merged} 条`)
    return { groups, calls, merged }
  }

  /** 从各人的说话方式里，沉淀出几条她自己不知不觉学会的说法（很少、很淡）。 */
  async function learnSelfStyle() {
    const version = shared.forgetVersion()
    const s = load()
    const pool = Object.entries(s.styles || {}).filter(([k]) => k !== 'self' && profileKey(k)).flatMap(([, v]) => v)
    if (pool.length < 3) return
    try {
      const out = await generate({
        module: 'memory', usageTask: '整理说话习惯',
        cfg: getConfig(),
        system: `你是「${selfName(getConfig())}」。下面是你和不同的人聊天时注意到的说话习惯，以及你自己已经养成的说法。挑出你和大家聊久了、自然会被带上的说话方式（口头禅、语气词、发消息的节奏），保持你原本的性格，不超过 6 条，每条不超过 20 字。只输出 JSON 数组。`,
        text: `已经养成的：\n${styleOf('self').map((x) => '- ' + x).join('\n') || '（还没有）'}\n\n大家的说话习惯：\n${pool.map((x) => '- ' + x).join('\n')}`,
        maxTokens: 800,
        temperature: 0.3,
      })
      if (version !== shared.forgetVersion()) return
      const m = out.match(/\[[\s\S]*\]/)
      const arr = m ? JSON.parse(m[0]).map((t) => String(typeof t === 'string' ? t : t?.text || '')) : []
      if (arr.length) setStyle('self', arr)
    } catch (error) {
      log.warn('沉淀说话方式失败：', error.message)
    }
  }

  async function extractIdle() {
    if (busy) return { ok: true, busy: true }
    // 峰谷省钱：峰时空闲提炼先不跑，聊天流水保留 7 天，谷时/下次整理再补
    if (shouldDeferBackground(getConfig())) {
      if (!idleDeferLogged) { log.debug?.('峰时：空闲提炼推迟到谷时再做（聊天流水还在，不会丢）'); idleDeferLogged = true }
      return { ok: true, deferred: true }
    }
    idleDeferLogged = false
    busy = true
    const startedAt = Date.now()
    let batches = 0
    try {
      await hub?.refreshFriends?.()
      const pending = new Map()
      const latest = new Map()
      const state = load()
      for (const day of hub.chatLogDays()) {
        if (day > dayKey()) continue
        const all = hub.chatLogOf(day)
        const saved = state.processed?.[day]
        const progress = saved && typeof saved === 'object' ? saved : { offset: 0, end: 0, chats: {} }
        const seen: Record<string, any> = {}
        for (let i = 0; i < all.length; i++) {
          const l = all[i]
          const chatId = String(l.chatId || '')
          if (!isPrivateRoom(chatId) && !isGroupRoom(chatId)) continue
          if (!l.forgottenAt && Number(l.t) > (latest.get(chatId) || 0)) latest.set(chatId, Number(l.t))
          if (i < (progress.offset || 0)) continue
          const position = seen[chatId] || 0
          if (i < (progress.end || 0)) seen[chatId] = position + 1
          if (i < (progress.end || 0) && position < (progress.chats?.[chatId] || 0)) continue
          if (l.forgottenAt || isIdleDone(progress, i)) continue
          if (!pending.has(chatId)) pending.set(chatId, new Map())
          const days = pending.get(chatId)
          if (!days.has(day)) days.set(day, [])
          days.get(day).push({ line: l, index: i })
        }
      }
      const idleMs = (getConfig().memory.extractIdleMinutes ?? 30) * 60_000
      const minLines = getConfig().memory.extractMinLines ?? 20
      // 先按来源排好队：私聊 → 小群 → 大群。同一来源内部仍按天、按 80 行切批。
      const queues = [...pending.entries()]
        .map(([chatId, days]) => {
          const count = [...days.values()].reduce((n, rows) => n + rows.length, 0)
          const chunks = []
          for (const [day, rows] of days) for (let n = 0; n < rows.length; n += EXTRACT_LINES) chunks.push({ day, rows: rows.slice(n, n + EXTRACT_LINES) })
          return { chatId, count, lastAt: latest.get(chatId) || 0, chunks, cursor: 0, stopped: false }
        })
        .filter((q) => q.count >= minLines && q.lastAt && startedAt - q.lastAt >= idleMs)
        .sort((a, b) => compareExtractRank(extractRank(a.chatId, a.count, a.lastAt), extractRank(b.chatId, b.count, b.lastAt)))

      // 每个来源一轮只发一批，轮着来：私聊再少也先轮到，大群再大也不能一次把 12 批吃光。
      let lastActivityRevision = hub?.chatLogRevision?.()
      const lastActivity = (chatId) => {
        const revision = hub?.chatLogRevision?.()
        if (revision !== undefined && revision === lastActivityRevision) return latest.get(chatId) || 0
        // 提炼期间流水有变化（或宿主没提供 revision）：重扫最近发言时间，聊天刚又热闹起来就先放下它。
        latest.clear()
        for (const d of hub.chatLogDays()) for (const l of hub.chatLogOf(d)) {
          const id = String(l.chatId || '')
          if (!(isPrivateRoom(id) || isGroupRoom(id)) || l.forgottenAt) continue
          const t = Number(l.t) || 0
          if (t > (latest.get(id) || 0)) latest.set(id, t)
        }
        lastActivityRevision = revision
        return latest.get(chatId) || 0
      }
      let progressed = true
      while (batches < EXTRACT_LIMIT && progressed) {
        progressed = false
        for (const q of queues) {
          if (batches >= EXTRACT_LIMIT) break
          while (!q.stopped && q.cursor < q.chunks.length) {
            const last = lastActivity(q.chatId)
            if (!last || Date.now() - last < idleMs) { q.stopped = true; break }
            const task = q.chunks[q.cursor++]
            const current = hub.chatLogOf(task.day)
            const part = task.rows.flatMap(({ index }) => {
              const line = current[index]
              return line?.chatId === q.chatId && !line.forgottenAt ? [{ index, line }] : []
            })
            if (!part.length) { progressed = true; continue }
            // issue #376：空闲提炼同样要给交互回合让路（之前已 checkpoint 的进度保留）。
            if (turnInProgress()) { noteTurnYield(); return { ok: true, batches, yielded: true } }
            if (!takeBatch()) return { ok: true, batches }
            const version = shared.forgetVersion()
            const key = `idle:${task.day}:${q.chatId}:${part[0].index}`
            const checkpoint = () => {
              if (extractionStale(task.day, part.filter((x) => !x.line.forgottenAt).map((x) => x.index), version)) throw new Error('聊天中有新的忘记请求，稍后重新提炼')
              const s = load()
              if (s.badBatches) delete s.badBatches[key]
              s.processed = s.processed || {}
              const saved = s.processed[task.day]
              const progress = saved && typeof saved === 'object' ? saved : { offset: 0, end: 0, chats: {} }
              s.processed[task.day] = { ...progress, idle: markIdle(progress, part.map((x) => x.index)) }
              save(s)
            }
            const r = await extractLines(q.chatId, part.map((x) => x.line), checkpoint)
            if (!r.ok) {
              const fails = recordBatchFailure(key, r)
              log.warn(`${q.chatId} 的空闲批次连续 ${fails} 次提炼不出来，跳过（流水还在）`)
              checkpoint()
            }
            batches++
            progressed = true
            break // 这个来源这轮先让出，下一圈再轮到它
          }
        }
      }
      return { ok: true, batches }
    } catch (error) {
      log.warn('空闲提炼失败：', error.message)
      return { ok: false, message: error.message }
    } finally {
      try { if (batches) await refreshProfiles(startedAt) }
    finally { hintCache.tail = null; busy = false }
    }
  }

  /** 关掉每日提炼时仍可按保留期压缩流水，不额外提炼事实。 */
  async function cleanupWithoutExtraction(days) {
    if (busy) return
    busy = true
    try {
      const cutoff = days < 0 ? '' : dayKey(new Date(Date.now() - days * 86400_000))
      for (const day of hub.chatLogDays() || []) {
        if (!cutoff || day >= cutoff) continue
        const rows = structuredClone(hub.chatLogOf(day))
        if (!await compressChatlog(day, rows)) break
        if (digest(hub.chatLogOf(day)) !== digest(rows)) continue
        if (!deleteLogAndProgress(day)) break
      }
      await compressOld()
    } finally {
      busy = false
      hintCache.tail = null
    }
  }

  /** 每分钟调一次：空闲聊天先提炼，定时整理保留兜底。 */
  let tickBusy = false
  async function tick() {
    if (getConfig().debug) return
    if (tickBusy) return
    tickBusy = true
    try { return await tickOnce() } finally { tickBusy = false }
  }

  async function tickOnce() {
    const cfg = getConfig().memory
    if (cfg.enabled && cfg.shortTerm !== false && !busy && !shouldDeferBackground(getConfig())) await updateShortTerms()
    if (cfg.enabled && cfg.vector?.enabled) {
      // 峰谷省钱：峰时跳过这一轮 embedding 同步，谷时下一次 tick 再补（向量检索本身仍然可用，只是索引旧一点）
      if (shouldDeferBackground(getConfig())) {
        if (!vectorDeferLogged) { log.debug?.('峰时：向量索引同步推迟到谷时再同步'); vectorDeferLogged = true }
      } else {
        vectorDeferLogged = false
        const indexed = () => index().docs.map((d) => d.it)
        try {
          await vector.sync(indexed(), indexed)
          // 向量库刚补上新条目时才建联想边；建过的用签名跳过，不每分钟重算全库。
          await buildAssoc()
        } catch (error) { log.debug?.('向量索引同步失败，稍后再试') }
      }
    }
    if (!cfg.enabled || !cfg.dailyConsolidate) {
      // 没开每日整理时也按 keepChatlogDays 清理：-1 不清、0 沿用原来的 14 天、N 按 N 天
      const keepDays = Number(getConfig().memory.keepChatlogDays)
      if (keepDays !== -1) {
        const days = keepDays > 0 ? keepDays : 14
        if (cfg.gistEnabled === false) {
          const cutoff = dayKey(new Date(Date.now() - days * 86400_000))
          for (const day of hub.chatLogDays() || []) if (day < cutoff) deleteLogAndProgress(day)
        } else if (cfg.enabled) await cleanupWithoutExtraction(days)
      } else if (cfg.enabled && cfg.gistEnabled !== false) await cleanupWithoutExtraction(-1)
      return
    }
    const s = load()
    const today = dayKey()
    const now = new Date()
    const mins = now.getHours() * 60 + now.getMinutes()
    const runs = s.runs || {}
    const due = (cfg.consolidateTimes || []).filter((t) => {
      const [hh, mm] = String(t).split(':').map(Number)
      return mins >= hh * 60 + mm && runs[t] !== today
    })
    if (Date.now() < retryAt || busy) return
    const r: Record<string, any> = due.length ? await consolidate({ includeToday: true, background: true }) : cfg.extractIdleMinutes > 0 ? await extractIdle() : { ok: true }
    if (r.busy) return
    // 失败后退避：10 分钟起步翻倍，最多 2 小时，不每分钟打一次模型
    failures = r.ok ? 0 : failures + 1
    retryAt = r.ok ? 0 : Date.now() + Math.min(120, 10 * 2 ** (failures - 1)) * 60_000
    // 提炼预算用完时也要把今天这次标记成「跑过」：否则 tick 每分钟重试一次、日志刷屏到第二天。
    // 没到预算、只是这次批次上限（incomplete）则继续等下一分钟接着提炼。
    if (r.ok && due.length && (!r.incomplete || r.budgetExhausted)) {
      const s2 = load()
      s2.runs = { ...(s2.runs || {}) }
      for (const t of due) s2.runs[t] = today
      save(s2)
      if (r.budgetExhausted) log.info('今天的提炼预算用完了，剩下的流水留到明天或手动「现在整理一次」')
    }
  }

  return { dayKey, isIdleDone, safeGistText, compressDetails, turnInProgress, noteTurnYield, consolidate, tick, isBusy: () => busy }
}
