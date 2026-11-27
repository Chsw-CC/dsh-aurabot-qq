import { factTiers } from './query/rules.ts'
import { isCurrent } from './query/query.ts'

export function createGraphApi({ load, save, getConfig, setConfig, vector, touch }: Record<string, any>) {
  return {
    // ── 星图（memory-graph.js）要用的几个接口 ──
    // 星图只管可视化，**读**记忆；除了 setTier（手动点层级）和 touch（点击复习）
    // 之外都不改数据。tier 的值域映射放在 memory-graph.js 里做，这边只认 rc1 的数字档。
    /**
     * 每条记忆的「清晰度参数」：tau（决定遗忘速度）、tier、lastHit。
     * 星图用 tau 算艾宾浩斯亮度，不用我们这边的 retention()，因为它要画的是「星星多久会暗」。
     * 只读，不落盘。
     */
    metaAll: () => {
      const now = Date.now()
      return load().items.filter((m) => isCurrent(m)).map((m) => ({
        id: m.id,
        tier: Number.isInteger(m.tier) ? m.tier : (m.tier === 'core' ? 'core' : undefined),
        // 和 retention() 里的 tau 公式保持一致：20 × (1+min(10,hitDays)) × (0.5+importance)
        tau: 20 * (1 + Math.min(10, Number(m.hitDays) || 0)) * (0.5 + (Number(m.importance) || 0.5)),
        lastHit: Number(m.lastHit) || 0,
        at: Number(m.at) || 0,
        importance: Number(m.importance) || 0.5,
      }))
    },
    /**
     * 过时/归档的记忆（星图上的「归档星云」）。
     * rc1 没有单独的归档表，过时的就是 invalidAt 有值的那些。
     */
    archived: () => load().items.filter((m) => !isCurrent(m)).map((m) => ({
      id: m.id,
      text: m.text,
      about: m.about,
      aboutName: m.aboutName,
      tags: m.tags,
      source: m.source,
      at: m.at,
      importance: m.importance,
      tier: m.tier,
      invalidAt: m.invalidAt,
      hitDays: m.hitDays,
      lastHit: m.lastHit,
    })),
    /**
     * 手动改层级（星图上点「改成长期/重要」）。
     * 只接受 0~3 的整数；'core' 是压缩产物，不许手动改成它，也不许把它改成数字档。
     */
    setTier: (id, tier) => {
      const t = Number(tier)
      if (!Number.isInteger(t) || t < 0 || t > 3) return { ok: false, message: '层级只能是 0~3' }
      const s = load()
      const m = (s.items || []).find((x) => x.id === String(id))
      if (!m || !isCurrent(m)) return { ok: false, message: '找不到这条记忆' }
      if (m.tier === 'core') return { ok: false, message: '长期印象不能被手动改层级' }
      // 手动改档**直接生效**，不走「只升不降」：面板上明确点了「临时」就应该是临时。
      // （add/update 里的 Math.max 是防自动流程把档位降下去，不能套到用户手动操作上。）
      m.tier = t
      // 改档后重置升档起点：新档位从今天重新累计，否则会拿旧 tierSince 直接涨满
      if (t > 0) m.tierSince = Date.now()
      else delete m.tierSince
      save(s)
      return { ok: true, message: '已改为' + ({ 0: '永久', 1: '临时', 2: '长期', 3: '重要' })[t] + '记忆' }
    },
    /**
     * 开关「自动回忆」。rc1 没有独立的 autoRecall 布尔，控制它是 recallMode：
     *   'always'  = 每轮都查（相当于开）
     *   'trigger' = 提到过去时才查（相当于关）
     * 星图面板上那个总开关映射到这里，不去造第二个开关，免得多出个互相打架的配置。
     * 必须走宿主注入的 setConfig（它会同时更新内存里的 cfg 和落盘）；
     * 直接改 getConfig() 的返回值是无效的——那是宿主的对象，改完下轮读到的还是旧的。
     */
    setAutoRecall: (on) => {
      if (typeof setConfig !== 'function') return { ok: false, message: '当前环境不支持改配置' }
      setConfig(cfg => ({ ...cfg, memory: { ...cfg.memory, recallMode: on ? 'always' : 'trigger' } }))
      return { ok: true, message: on ? '自动回忆已打开（每轮都查）' : '自动回忆已关（只在提到过去时查）' }
    },
    // 星图点「还记得」时用：整理一份命中，让她真的复习一次（会涨 hitDays / 刷新 lastHit）
    touch,
    stats: () => {
      const state = load()
      const items = state.items
      const live = items.filter((m) => isCurrent(m))
      // beta 侧的 factTiers（面板要显示档位天数）
      const factTierList = factTiers(getConfig().memory.tierDays)
      const assoc = state.assoc && typeof state.assoc === 'object' ? state.assoc : {}
      // 联想边在面板上要能看见：条数和建边时间，避免「开了但没生效」这种静默状态
      const assocEdges = Object.values(assoc).reduce((n: number, list) => n + (Array.isArray(list) ? list.length : 0), 0)
      // beta 这一版的向量实现是 memory-vector.js（provider 可配）。
      // 注意两个字段含义不同，别混：
      //   vector     = 已同步进索引的条数（关掉检索后也照样显示，方便判断「同步过没有」）
      //   vectorReady = 现在能不能真的用
      // 判断就绪要看"哪个实现"：本地实现有 ready()（模型装好了没有），
      // 在线实现看 status().configured（地址和模型填了没有）。
      // 只用 configured 会让本地模式永远显示「没就绪」（它在 status() 里恒为 false）。
      let vcount = 0
      try { vcount = vector && typeof vector.count === 'function' ? vector.count(items) : 0 } catch (error) { vcount = 0 }
      let vstat = null
      try { vstat = vector && typeof vector.status === 'function' ? vector.status(items) : null } catch (error) { vstat = null }
      const vecCfg = getConfig().memory?.vector || {}
      const vecMode = String(vecCfg.mode || (vecCfg.baseUrl ? 'remote' : 'local'))
      let vecReady = false
      if (vector) {
        if (typeof vector.ready === 'function') {
          try { vecReady = Boolean(vector.ready()) } catch (error) { vecReady = false }
        } else {
          vecReady = Boolean(vstat && vstat.configured)
        }
      }
      // 模型下载状态：本地实现才有 modelStatus()（能显示「正在下载 / 下载失败」）
      const vmodel = (vector && typeof vector.modelStatus === 'function') ? vector.modelStatus() : null
      // vectorLocal：明确告诉面板「记忆联想现在能不能生效」。
      // 向量没就绪时它原本什么都不显示，用户只会以为「开关打开了却没反应」。
      return { factTiers: factTierList, count: live.length, auto: live.filter((m) => m.source === 'auto').length, events: live.filter((m) => m.source === 'event').length, outdated: items.length - live.length, vector: vcount, vectorReady: vecReady, vectorMode: vecMode, vectorLastError: vstat?.lastError || '', vectorLastErrorAt: vstat?.lastErrorAt ?? null, vectorModel: vmodel || (vstat ? { present: vecReady, running: false, error: String(vstat.lastError || '') } : null), vectorLocal: { wanted: vecCfg.enabled !== false && vecMode === 'local', ready: vecReady, enabled: vecCfg.enabled !== false }, assoc: Math.round(assocEdges / 2), assocAt: state.assocBuiltAt || 0, tierSince: live.filter((m) => m.tierSince).length }
    },
  }
}
