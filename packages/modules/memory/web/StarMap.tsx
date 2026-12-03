import React from '../../../../client/core/ui/react.ts'
import { useState, useEffect, useRef } from '../../../../client/core/ui/react.ts'
import { get } from '../../../../client/core/api/api.ts'
import { Btn, Card, usePersisted } from '../../../../client/core/ui/ui.ts'
import {
  SM_TIER_LABEL,
  SM_CHILD_TINTS,
  SM_GROUP_TINTS,
  smClamp,
  smTintIndexOf,
  smShortText,
} from '../../../../client/tabs/memory/starmap-data.ts'
import { smDraw } from '../../../../client/tabs/memory/starmap-canvas.ts'

/** 星图开关/筛选存在本地，切页再回来不会重置。 */

function StarMap({ toast, onChanged }) {
  // 默认展开；收起状态存本地，切页回来不会又弹开。
  const [open, setOpen] = usePersisted('sm.open', true)
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [sel, setSel] = useState(null)
  const [groupSel, setGroupSel] = useState('')
  const [childSel, setChildSel] = useState('')
  // hover 只用来切鼠标样式（低频），悬停目标本体走 hoverRef / hoverGroupRef
  const [hover, setHover] = useState(null)
  // 面板开关（和原版一致）
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = usePersisted('sm.typeFilter', '')
  const [quickFilter, setQuickFilter] = usePersisted('sm.quickFilter', '')
  const [tierFilter, setTierFilter] = usePersisted('sm.tierFilter', '')
  // 这几项是「看图的偏好」，不该每次切页都重置回默认，存本地
  const [spin, setSpin] = usePersisted('sm.spin', true)
  const [glow, setGlow] = usePersisted('sm.glow', true)
  const [motion, setMotion] = usePersisted('sm.motion', true)
  const [edgeOn, setEdgeOn] = usePersisted('sm.edgeOn', true)
  const [edgeMode, setEdgeMode] = usePersisted('sm.edgeMode', 'subtle')
  const [edgeStrength, setEdgeStrength] = usePersisted('sm.edgeStrength', 0.3)
  const [edgeMax, setEdgeMax] = useState(60)
  const [edgeKinds, setEdgeKinds] = useState(['person', 'tag', 'similar', 'conflict', 'assoc'])
  const [detail, setDetail] = useState(null)
  // 编辑框（原版点「编辑」后出现，改文字和重要度）
  const [edit, setEdit] = useState(null)
  // 画布左上角的模块清单：**默认收起来**，不挡星星；点标题才展开。
  const [legendOpen, setLegendOpen] = usePersisted('sm.legendOpen', false)

  const canvasRef = useRef(null)
  const wrapRef = useRef(null)
  const bgRef = useRef(null)
  const glowRef = useRef(null)
  const viewRef = useRef(null)
  const hitsRef = useRef([])
  const groupHitsRef = useRef([])
  // 绘制异常只记第一次，用来在面板上提示「星图画不出来是因为什么」
  const drawErrRef = useRef('')
  const [drawErr, setDrawErr] = useState('')
  const childHitsRef = useRef([])
  const hoverRef = useRef(null)
  // 鼠标移动时用这两个 ref 记当前悬停目标：渲染循环每帧读它们，
  // 只在「换了一颗星」时才 setState（只为切光标），避免每像素都重渲染。
  const localHoverRef = useRef(null)
  const hoverGroupRef = useRef('')
  const labelBoxesRef = useRef([])
  const labelSeenRef = useRef(new Map())
  const dragRef = useRef(null)

  const load = async () => {
    setBusy(true)
    try {
      const r = await get('/memory/graph')
      if (!r.ok) {
        toast(r.message || '星图加载失败', 'err')
        return
      }
      setData(r)
    } catch (e) {
      toast('星图加载失败：' + e.message, 'err')
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (open && !data) load()
  }, [open])

  const post = async (path, body, okMsg) => {
    try {
      const r = await fetch('/aurabot/api' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
      }).then((x) => x.json())
      toast(r.message || (r.ok ? okMsg || '完成' : '失败'), r.ok ? 'ok' : 'err')
      if (r.ok) {
        // 不要先 setData(null)：那会让渲染 effect 以 data=null 白跑一次。
        // 直接重新拉一次，成功后用新数据替换，顺便把侧栏详情同步到最新状态。
        const fresh = await get('/memory/graph').catch(() => null)
        if (fresh && fresh.ok) {
          setData(fresh)
          setDetail((cur) => (cur ? (fresh.stars || []).find((s) => s.id === cur.id) || null : null))
        }
        onChanged?.()
      }
      return r
    } catch (e) {
      toast('操作失败：' + e.message, 'err')
      return { ok: false }
    }
  }

  // ── 渲染循环 ──
  useEffect(() => {
    if (!open || !data) return
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return
    if (!viewRef.current) {
      // zoom 的初值必须和 targetZoom 一致，否则第一帧从 1.7 一路缩到 1.2，
      // 眼睛会看到画面「突然动了一下」——这就是每次进页面都觉得突兀的原因。
      viewRef.current = {
        yaw: 0.45,
        pitch: 0.32,
        zoom: 1.2,
        targetZoom: 1.2,
        cam: { x: 0, y: 0, z: 0 },
        camTarget: { x: 0, y: 0, z: 0 },
        camScale: 1,
        camScaleTarget: 1,
        focusId: null,
        fYaw: 0.45,
        fPitch: 0.32,
        vYaw: 0,
        vPitch: 0,
        dragging: false,
      }
    }
    const view = viewRef.current
    const bgCanvas = bgRef.current || (bgRef.current = document.createElement('canvas'))
    const glowCanvas = glowRef.current || (glowRef.current = document.createElement('canvas'))
    // 子星云名字只在选中变化时算一次；放进 tick 里会变成每帧一次全量扫描（60fps 白烧 CPU）。
    const childLabel = (() => {
      if (!childSel) return ''
      for (const g of data.layout?.groups || []) {
        const hit = (g.childClusters || []).find((c) => c.id === childSel)
        if (hit) return hit.label
      }
      return ''
    })()
    let raf = 0
    let last = performance.now()
    const tick = (time) => {
      const dt = Math.min(0.05, (time - last) / 1000)
      last = time
      if (!view.dragging) {
        if (view.focusId) {
          const dy =
            ((((view.fYaw - view.yaw + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI
          view.yaw += dy * Math.min(1, dt * 4.5)
          view.pitch += (view.fPitch - view.pitch) * Math.min(1, dt * 4.5)
          view.vYaw = 0
          view.vPitch = 0
          // 到达目标角度就解除锁定，否则视角会一直被拽回默认、拖不动
          if (Math.abs(dy) < 0.005 && Math.abs(view.fPitch - view.pitch) < 0.005) view.focusId = null
        } else {
          view.yaw += view.vYaw * dt * 60
          view.pitch = smClamp(view.pitch + view.vPitch * dt * 60, -1.25, 1.25)
          const decay = Math.pow(0.9, dt * 60)
          view.vYaw *= decay
          view.vPitch *= decay
          if (spin && !sel && !groupSel) view.yaw += dt * 0.05
        }
      }
      view.zoom += (view.targetZoom - view.zoom) * Math.min(1, dt * 9)
      const camLerp = Math.min(1, dt * 3.6)
      // 安全阀：防止镜头被挪到星图外面（只兜住离谱值，不限制正常聚焦）。
      // 旧版聚焦是「完整移到目标坐标」，所以上限放到 1.1 倍半径；
      // camScale 下限同步放宽到 0.2（旧版 focusOn 用 0.5、focusPoint 用 0.45）。
      const Rlim = (data.layout && data.layout.radius) || 470
      const camLim = Rlim * 1.1
      view.camTarget.x = smClamp(view.camTarget.x, -camLim, camLim)
      view.camTarget.y = smClamp(view.camTarget.y, -camLim, camLim)
      view.camTarget.z = smClamp(view.camTarget.z, -camLim, camLim)
      view.camScaleTarget = smClamp(view.camScaleTarget, 0.2, 3)
      view.cam.x += (view.camTarget.x - view.cam.x) * camLerp
      view.cam.y += (view.camTarget.y - view.cam.y) * camLerp
      view.cam.z += (view.camTarget.z - view.cam.z) * camLerp
      view.camScale += (view.camScaleTarget - view.camScale) * camLerp
      const W = Math.max(320, Math.round(wrap.clientWidth))
      const H = Math.max(340, Math.round(W * 0.62))
      const dpr = window.devicePixelRatio || 1
      const pw = Math.floor(W * dpr),
        ph = Math.floor(H * dpr)
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw
        canvas.height = ph
      }
      canvas.style.width = W + 'px'
      canvas.style.height = H + 'px'
      const ctx = canvas.getContext('2d')
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, H)
      labelBoxesRef.current = []
      // 兜底：smDraw 里任何一处抛异常都会让 requestAnimationFrame 链断掉，
      // 画布从此一片空白（连星星都没有）。捕获后把画面清成空、继续下一帧，
      // 至少不会整块卡死；错误只记一次，免得每帧刷屏。
      try {
        const out = smDraw(ctx, {
          W,
          H,
          stars: data.stars || [],
          layout: data.layout,
          stats: data.stats,
          edges: data.edges,
          view,
          bgCanvas,
          glowCanvas,
          hover: hoverRef,
          labelBoxes: labelBoxesRef,
          labelSeen: labelSeenRef,
          now: time,
          opt: {
            query,
            typeFilter,
            quickFilter,
            tierFilter,
            spin,
            glow,
            motion,
            edgeOn,
            edgeMode,
            edgeStrength,
            edgeMax,
            edgeKinds,
            selected: sel,
            groupSelected: groupSel,
            groupChild: childSel,
            groupChildLabel: childLabel,
            hoverGroup: hoverGroupRef.current,
          },
        })
        hitsRef.current = out.hits
        groupHitsRef.current = out.groupHits
        childHitsRef.current = out.childHits
        drawErrRef.current = ''
      } catch (e) {
        if (!drawErrRef.current) {
          drawErrRef.current = e && e.message ? e.message : String(e)
          setDrawErr(drawErrRef.current)
          console.error('[星图] 绘制失败：', e)
        }
        hitsRef.current = []
        groupHitsRef.current = []
        childHitsRef.current = []
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [
    open,
    data,
    sel,
    groupSel,
    childSel,
    spin,
    glow,
    motion,
    query,
    typeFilter,
    quickFilter,
    tierFilter,
    edgeOn,
    edgeMode,
    edgeStrength,
    edgeMax,
    edgeKinds,
  ])

  // 滚轮缩放（passive: false 才能 preventDefault）
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onWheel = (event) => {
      event.preventDefault()
      const view = viewRef.current
      if (!view) return
      view.targetZoom = smClamp(view.targetZoom * Math.exp(-event.deltaY * 0.0015), 0.55, 15)
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [open, data])

  // ── 鼠标交互 ──
  const pick = (x, y) => {
    let best = null,
      bestD = Infinity
    for (const hit of hitsRef.current) {
      const d = Math.hypot(hit.x - x, hit.y - y)
      if (d <= hit.r && d < bestD) {
        bestD = d
        best = hit
      }
    }
    return best
  }
  const pickGroup = (x, y) => {
    let best = null,
      bestD = Infinity
    for (const hit of groupHitsRef.current) {
      const d = Math.hypot(hit.x - x, hit.y - y)
      if (d <= hit.r && d < bestD) {
        bestD = d
        best = hit
      }
    }
    return best
  }
  const pickChild = (x, y) => {
    let best = null,
      bestD = Infinity
    for (const hit of childHitsRef.current) {
      const d = Math.hypot(hit.x - x, hit.y - y)
      if (d <= hit.r && d < bestD) {
        bestD = d
        best = hit
      }
    }
    return best
  }
  const onDown = (e) => {
    // 只有左键才开始拖拽。右键会触发 contextmenu，如果这里也记起点，
    // 右键那一下会被当成一次拖拽，视角直接被甩走（截图里星点飞了的真因）。
    if (e.button !== 0) return
    dragRef.current = {
      x: e.clientX,
      y: e.clientY,
      yaw: viewRef.current?.yaw || 0.45,
      pitch: viewRef.current?.pitch || 0.32,
    }
    if (viewRef.current) {
      viewRef.current.dragging = true
      // 拖拽立即打断「返回动画」的视角锁定，否则镜头会被拽回默认角度
      viewRef.current.focusId = null
    }
  }
  const onMove = (e) => {
    const d = dragRef.current
    const canvas = canvasRef.current
    if (!canvas || !viewRef.current) return
    if (!d) {
      // 悬停检测。只写 ref，不 setState —— 渲染循环每帧都读 hoverRef，
      // 每移动一次鼠标就 setState 会把 React 拖垮（原版也是只用 ref）。
      const rect = canvas.getBoundingClientRect()
      const mx = e.clientX - rect.left,
        my = e.clientY - rect.top
      const s = pick(mx, my)
      const g = pickGroup(mx, my)
      const nextId = s ? s.id : null
      if (localHoverRef.current !== nextId) {
        localHoverRef.current = nextId
        hoverRef.current = nextId
        // 只为了让光标样式变一下，这个变化频率低，setState 可以接受
        setHover(nextId)
      }
      hoverGroupRef.current = g ? g.id : ''
      return
    }
    // 右键/中键拖拽不动视角（也防住按住右键移动时把镜头甩飞）
    if (e.buttons && (e.buttons & 1) === 0) return
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y
    viewRef.current.yaw = d.yaw + dx * 0.007
    viewRef.current.pitch = smClamp(d.pitch + dy * 0.007, -1.25, 1.25)
    viewRef.current.vYaw = dx * 0.0006
    viewRef.current.vPitch = dy * 0.0006
  }
  const onUp = (e) => {
    const d = dragRef.current
    dragRef.current = null
    if (viewRef.current) viewRef.current.dragging = false
    if (!d) return
    // 位移阈值对齐旧版（12px）：手在「按下→抬起」间难免微动，3px 太严，
    // 几乎每次点击都被当成拖拽丢掉，点星团/星星自然「没反应」。
    const moved = Math.abs(e.clientX - d.x) > 12 || Math.abs(e.clientY - d.y) > 12
    if (moved) return
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const mx = e.clientX - rect.left,
      my = e.clientY - rect.top
    const child = pickChild(mx, my)
    const zoomNow = viewRef.current?.zoom || 1
    // 星星可点条件对齐旧版 panel.js：放大到 1.75 以上，或已经钻进某个星团/子星云。
    // 光有 zoom 门槛不够——点星团聚焦后 zoom 只到 1.7（< 1.8），此时想点团内星星会落空。
    const star = zoomNow >= 1.75 || groupSel || childSel ? pick(mx, my) : null
    const groupHit = pickGroup(mx, my)
    // 点击点是否落在「当前聚焦子星云」的命中圈内。点错星星时落点可能同时擦到
    // 兄弟子星云（pickChild 会返回更近的那个）；只要还在当前子星云命中圈内，
    // 就属于「子星云内空白/点错」，必须不动——这是最高优先级规则。
    const inCurrentChild =
      Boolean(childSel) &&
      childHitsRef.current.some((h) => h.id === childSel && Math.hypot(h.x - mx, h.y - my) <= h.r)
    // 退回「只聚焦父团」：清子星云聚焦，镜头回到父团，缩放回团级。供两处复用。
    // 保留 sel/detail：选中星星的**连接线**要留着——子星团之间的星星常有边，
    // 转移时清掉选中会让人看不到这些连接（用户明确要求）。
    const backToParent = () => {
      setChildSel('')
      setEdit(null)
      const pg = (data.layout?.groups || []).find((x) => String(x.id) === groupSel)
      if (pg && viewRef.current) {
        viewRef.current.focusId = null
        viewRef.current.camTarget = { x: Number(pg.x) || 0, y: Number(pg.y) || 0, z: Number(pg.z) || 0 }
        viewRef.current.camScaleTarget = 0.5
        viewRef.current.targetZoom = 1.7
      }
    }
    // 星星优先（点星星要看具体记忆），其次子星云，最后星团——对齐旧版 pick 顺序
    // star → child → group。星星常会挤在子星云的命中圈内，若让子星云先命中，
    // 点星星永远被抢走、看不了详情。
    // 「点歪了不该动」的基准是「当前聚焦的子星云」（不是父团）：
    // 点在当前子星云内 → 不动；点在子星云外 → 该切换切换、该退回退回。

    if (star) {
      // 不清 groupSel、也不清 childSel：点星星只是「顺便看一眼详情」，不改变
      // 所在层级（点前在子星云里，点完还在子星云里）。清了会解除「只显示选中
      // 星团/子星云」的过滤，所有星团重新出现，视觉上像视角被重置。
      setSel(star.id)
      const full = (data.stars || []).find((s) => s.id === star.id)
      if (!full) toast('这条记忆已不在星图里', 'err')
      setDetail(full || null)
      // 换了一颗星才清编辑框；点同一颗星保留，免得打断正在编辑的内容
      if (star.id !== sel) setEdit(null)
      // 点星星**不动镜头**：镜头一挪，当前星团就被甩出画面，看起来像「视角被重置」。
      if (viewRef.current) viewRef.current.focusId = null
      return
    }
    if (child) {
      // 点中的子星云 = 当前聚焦的子星云，或点击点仍落在当前子星云命中圈内 →
      // 都属于「子星云内空白/点错」，不动（最高优先级，点歪了不能被移走视角）。
      if (child.id === childSel || inCurrentChild) return
      // 点中「别的子星云」（同团兄弟或跨团）：有意点击，转移聚焦过去。
      // 保留 sel/detail：选中星星的**连接线**要留着——子星团之间的星星常有边，
      // 转移时清掉选中会让人看不到这些连接（用户明确要求）。只清编辑框。
      setGroupSel(child.group)
      setChildSel(child.id)
      setEdit(null)
      // 和旧版 focusPoint 一致：点开子星云时镜头跟到它的绝对坐标。
      // child.point 已经是「团坐标 + 子星云偏移」的绝对坐标，直接作镜头目标。
      // camScale 0.26 / zoom 2.6 对齐旧版 focusPoint(child, 2.6, 0.26)：
      // 比默认更近，让挤成一团的子星云尽量摊开、星星可分辨。
      const cp = child.point
      if (cp && viewRef.current) {
        viewRef.current.focusId = null
        viewRef.current.camTarget = {
          x: Number(cp.x) || 0,
          y: Number(cp.y) || 0,
          z: Number(cp.z) || 0,
        }
        viewRef.current.camScaleTarget = 0.26
        viewRef.current.targetZoom = 2.6
      }
      return
    }
    // 星团：走到这里说明这一下既没点中星星、也没点中子星云。
    if (groupHit) {
      // 最高优先级：点击点仍在「当前聚焦子星云」命中圈内 → 子星云内空白，不动。
      // （点错星星时可能同时命中父团/别的团，但都不能移动视角。）
      if (inCurrentChild) return
      // 关键：pickGroup 只返回「最近的那个团」，点在大团内部时可能同时压着别的团、
      // 且别的团圆心更近 → 会误判成「点别的团」。所以这里不认 pickGroup 的结果，
      // 单独判断「点击点是否落在当前聚焦星团的圆盘内」。
      const curGroupHit = groupSel ? groupHitsRef.current.find((h) => h.id === groupSel) : null
      const curDiskR = curGroupHit ? Number(curGroupHit.rr) || Number(curGroupHit.r) || 0 : 0
      const inCurrentGroupDisk =
        Boolean(curGroupHit) && Math.hypot(curGroupHit.x - mx, curGroupHit.y - my) <= curDiskR

      // 点在「当前聚焦星团」的圆盘内 = 团内：
      //  · 聚焦子星云时 → 这是「子星云外的父团空白」，退回父团
      //  · 只聚焦星团时 → 这是「团内空白」（当前层级内容），不动
      // 这样点在大团内部、即使那里同时压着别的大团，也不会被切走。
      if (inCurrentGroupDisk) {
        if (childSel) backToParent()
        return
      }
      const groupId = String(groupHit.id || '')
      if (groupId === groupSel) return
      // 点中「别的星团」且确实在当前团圆盘外：有意点击目标，正常切过去。
      // 同样保留 sel/detail（连接线），只清编辑框。
      setGroupSel(groupId)
      setChildSel('')
      setEdit(null)
      const g = (data.layout?.groups || []).find((x) => String(x.id) === groupId)
      if (g && viewRef.current) {
        // camScale 0.5：比默认视角近、但仍在「中枢显形阈值 0.55」之下。
        const cx = Number(g.x) || 0,
          cy = Number(g.y) || 0,
          cz = Number(g.z) || 0
        viewRef.current.focusId = null
        viewRef.current.camTarget = { x: cx, y: cy, z: cz }
        viewRef.current.camScaleTarget = 0.5
        viewRef.current.targetZoom = 1.7
      }
      return
    }
    // 点空白（没点中星星/子星云/星团）：点在「当前聚焦星团外」，逐级退回。
    //  · 聚焦子星云 → 退回聚焦父团
    //  · 聚焦星团   → 退回全景
    //  · 全景       → 不动
    // 退回时同样保留 sel/detail（连接线）：选中星星的边关系在退回全景后
    // 依然要能看到；要取消选中，点详情卡的「×」或换选另一颗星即可。
    if (childSel) {
      backToParent()
      return
    }
    if (groupSel) {
      setGroupSel('')
      setChildSel('')
      setEdit(null)
      resetView()
    }
    return
  }

  const resetView = () => {
    if (!viewRef.current) return
    const v = viewRef.current
    // 返回动画：zoom / cam / camScale 只设「目标值」，渲染循环会用 lerp 平滑逼近；
    // 不再直接赋值 zoom/cam/camScale，否则整片星空瞬间跳回默认（闪回）。
    // yaw/pitch 借 focusId 机制（fYaw/fPitch 是目标角度）平滑转回默认。
    v.focusId = '__home__'
    v.fYaw = 0.45
    v.fPitch = 0.32
    v.targetZoom = 1.2
    v.vYaw = 0
    v.vPitch = 0
    v.camTarget = { x: 0, y: 0, z: 0 }
    v.camScaleTarget = 1
  }

  const stars = data?.stars || []
  const groups = data?.layout?.groups || []
  const TIER_LABEL = SM_TIER_LABEL
  const TYPE_OPTS = [
    { v: '', t: '全部区域' },
    { v: 'person', t: '人物' },
    { v: 'event', t: '经历' },
    { v: 'knowledge', t: '知识' },
    { v: 'core', t: '核心' },
    { v: 'outdated', t: '已过时' },
    { v: 'archived', t: '已归档' },
  ]
  const stats =
    data?.stats ||
    (stars.length
      ? {
          total: stars.length,
          live: stars.filter((s) => !s.archivedAt && !s.invalidAt).length,
          archived: stars.filter((s) => s.archivedAt).length,
          bright: stars.filter((s) => (s.brightness || 0) >= 0.7).length,
          dim: stars.filter((s) => (s.brightness || 0) < 0.35).length,
        }
      : null)

  return (
    <Card
      title="记忆星图"
      desc="把记忆画成星空：越亮记得越牢，位置按人物/经历/知识/核心分区。点星星能复习、改层级、编辑或删除。"
      right={
        <div className="ab-flex" style={{ gap: 8 }}>
          <Btn
            small
            onClick={() => {
              setOpen(!open)
              if (!open && !data) load()
            }}
          >
            {open ? '收起' : '展开'}
          </Btn>
          {open ? (
            <Btn small onClick={() => post('/memory/graph/optimize', {}, '已优化')}>
              重新布局
            </Btn>
          ) : null}
          {open ? (
            <Btn small onClick={load}>
              {busy ? '刷新中…' : '刷新'}
            </Btn>
          ) : null}
        </div>
      }
    >
      {!open
        ? null
        : [
            <div key="stats" className="ab-note">
              {stats
                ? `共 ${stats.total} 颗星：存活 ${stats.live}、归档 ${stats.archived}、清晰 ${stats.bright}、快忘了 ${stats.dim}`
                : busy
                  ? '正在读取星图…'
                  : '还没有记忆，星图是空的'}
            </div>,

            // 搜索与筛选：搜索框吃掉剩余宽度，三个下拉固定宽度不抢位，右侧跟一个「重置」
            <div
              key="ctrl"
              style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', margin: '8px 0' }}
            >
              <input
                className="ab-input sm"
                style={{ flex: '1 1 160px', minWidth: 130 }}
                placeholder="搜星星：内容 / 人名 / 标签"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <select
                className="ab-input sm"
                style={{ flex: '0 0 auto', width: 96 }}
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
              >
                {TYPE_OPTS.map((o) => (
                  <option key={o.v} value={o.v}>
                    {o.t}
                  </option>
                ))}
              </select>
              <select
                className="ab-input sm"
                style={{ flex: '0 0 auto', width: 96 }}
                value={tierFilter}
                onChange={(e) => setTierFilter(e.target.value)}
              >
                {[
                  { v: '', t: '全部层级' },
                  { v: 'short', t: '临时' },
                  { v: 'long', t: '长期' },
                  { v: 'core', t: '永久' },
                ].map((o) => (
                  <option key={o.v} value={o.v}>
                    {o.t}
                  </option>
                ))}
              </select>
              <select
                className="ab-input sm"
                style={{ flex: '0 0 auto', width: 104 }}
                value={quickFilter}
                onChange={(e) => setQuickFilter(e.target.value)}
              >
                {[
                  { v: '', t: '不筛选' },
                  { v: 'dim', t: '只看快忘了' },
                  { v: 'recent', t: '只看最近 7 天' },
                ].map((o) => (
                  <option key={o.v} value={o.v}>
                    {o.t}
                  </option>
                ))}
              </select>
              <Btn small onClick={resetView}>
                重置视角
              </Btn>
            </div>,

            // 显示开关（缩成一行小字，不抢画布）
            <div
              key="opts"
              className="ab-flex"
              style={{ gap: 10, flexWrap: 'wrap', marginBottom: 8, fontSize: 12, opacity: 0.85 }}
            >
              {[
                ['自动旋转', spin, setSpin],
                ['辉光', glow, setGlow],
                ['动态星尘', motion, setMotion],
                ['关系线', edgeOn, setEdgeOn],
              ].map(([label, val, set]) => (
                <label
                  key={label}
                  style={{ display: 'flex', gap: 3, alignItems: 'center', cursor: 'pointer' }}
                >
                  <input type="checkbox" checked={val} onChange={(e) => set(e.target.checked)} />
                  {label}
                </label>
              ))}
              {edgeOn ? (
                <select
                  className="ab-input sm"
                  value={edgeMode}
                  onChange={(e) => setEdgeMode(e.target.value)}
                >
                  {[
                    { v: 'focus', t: '只在选中时' },
                    { v: 'subtle', t: '微光' },
                    { v: 'normal', t: '标准' },
                  ].map((o) => (
                    <option key={o.v} value={o.v}>
                      {o.t}
                    </option>
                  ))}
                </select>
              ) : null}
              {edgeOn && edgeMode !== 'focus' ? (
                <label style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
                  强度
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={edgeStrength}
                    onChange={(e) => setEdgeStrength(Number(e.target.value))}
                    style={{ width: 56 }}
                  />
                </label>
              ) : null}
            </div>,

            // 画布
            <div
              key="canvas"
              ref={wrapRef}
              style={{
                position: 'relative',
                borderRadius: 12,
                overflow: 'hidden',
                border: '1px solid rgba(120,160,220,0.25)',
                background: 'var(--ab-card-2)',
                minHeight: 360,
              }}
            >
              {!data ? (
                <div
                  key="ph"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--ab-sub)',
                    fontSize: 13,
                    letterSpacing: 1,
                  }}
                >
                  {busy ? '正在读记忆库…' : '星图待加载'}
                </div>
              ) : null}
              <canvas ref={bgRef} style={{ display: 'none' }} />
              <canvas ref={glowRef} style={{ display: 'none' }} />
              <canvas
                ref={canvasRef}
                style={{
                  display: 'block',
                  cursor: dragRef.current ? 'grabbing' : hover ? 'pointer' : 'grab',
                  touchAction: 'none',
                  opacity: data ? 1 : 0,
                  transition: 'opacity 110ms ease-out',
                }}
                onMouseDown={onDown}
                onMouseMove={onMove}
                onMouseUp={onUp}
                onMouseLeave={() => {
                  dragRef.current = null
                  if (viewRef.current) viewRef.current.dragging = false
                  hoverRef.current = null
                  localHoverRef.current = null
                  hoverGroupRef.current = ''
                  setHover(null)
                }}
              />
              <div
                key="legend"
                className="ab-thin-scroll"
                style={{
                  position: 'absolute',
                  left: 10,
                  top: 10,
                  width: legendOpen ? 160 : 'auto',
                  maxWidth: 'calc(100% - 20px)',
                  maxHeight: 'calc(100% - 20px)',
                  overflowY: 'auto',
                  overflowX: 'hidden',
                  zIndex: 3,
                  padding: legendOpen ? '3px 8px 3px 4px' : '3px 9px 3px 6px',
                  borderRadius: 8,
                  background: 'var(--ab-card)',
                  border: '1px solid rgba(120, 160, 220, 0.2)',
                  scrollbarWidth: legendOpen ? 'thin' : 'none',
                  scrollbarGutter: legendOpen ? 'stable' : 'auto',
                }}
              >
                <div
                  onClick={() => setLegendOpen((x) => !x)}
                  title={legendOpen ? '收起清单' : '展开清单（层级筛选 + 星团列表）'}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    padding: '2px 4px 4px',
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ fontSize: 10, letterSpacing: 1, color: 'var(--ab-sub)' }}>
                    {legendOpen ? '层级' : '清单'}
                  </span>
                  {!legendOpen ? (
                    <span style={{ fontSize: 10, color: 'var(--ab-sub)' }}>{'星团 ' + groups.length}</span>
                  ) : null}
                  <span style={{ fontSize: 10, color: 'var(--ab-sub)', flex: '0 0 auto' }}>
                    {legendOpen ? '－' : '＋'}
                  </span>
                </div>
                {!legendOpen ? null : (
                  <div
                    style={{
                      padding: '0 0 6px',
                      marginBottom: 4,
                      borderBottom: '1px solid rgba(120, 160, 220, 0.18)',
                    }}
                  >
                    {[
                      ['core', '永久', '255, 209, 102'],
                      ['long', '长期', '143, 197, 255'],
                      ['short', '临时', '159, 182, 216'],
                    ].map(([t, label, tint]) => {
                      const active = tierFilter === t
                      return (
                        <div
                          key={t}
                          onClick={() => setTierFilter(active ? '' : t)}
                          title={active ? '再点一次查看全部层级' : '只看' + label + '记忆'}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '2px 5px',
                            borderRadius: 5,
                            cursor: 'pointer',
                            background: active ? 'rgba(255, 209, 102, 0.12)' : 'transparent',
                          }}
                        >
                          <span
                            style={{
                              width: 7,
                              height: 7,
                              flex: '0 0 auto',
                              borderRadius: '50%',
                              background: `rgb(${tint})`,
                              boxShadow: `0 0 6px rgba(${tint}, 0.7)`,
                            }}
                          />
                          <span
                            style={{
                              flex: '1 1 auto',
                              fontSize: 11,
                              color: active ? '#9461ac' : 'var(--ab-ink)',
                            }}
                          >
                            {label}
                          </span>
                          <span style={{ fontSize: 10, color: 'var(--ab-sub)' }}>
                            {String(stars.filter((s) => s.tier === t).length)}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}
                {!legendOpen
                  ? null
                  : groups.map((g) => {
                      const tint =
                        g.id === 'archive'
                          ? '139, 147, 167'
                          : SM_GROUP_TINTS[smTintIndexOf(g.id)] || SM_GROUP_TINTS[0]
                      const active = groupSel === g.id
                      const children = g.childClusters || []
                      return (
                        <div key={g.id}>
                          <div
                            onClick={() => setGroupSel(active ? '' : g.id)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              padding: '3px 5px',
                              borderRadius: 5,
                              cursor: 'pointer',
                              background: active ? 'rgba(255, 209, 102, 0.12)' : 'transparent',
                            }}
                          >
                            <span
                              style={{
                                width: 7,
                                height: 7,
                                flex: '0 0 auto',
                                borderRadius: '50%',
                                background: `rgb(${tint})`,
                                boxShadow: `0 0 6px rgba(${tint}, 0.7)`,
                              }}
                            />
                            <span
                              style={{
                                flex: '1 1 auto',
                                minWidth: 0,
                                fontSize: 11,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                color: active ? '#9461ac' : 'var(--ab-ink)',
                              }}
                            >
                              {smShortText(g.label, 8)}
                            </span>
                            <span style={{ fontSize: 10, color: 'var(--ab-sub)' }}>{g.total}</span>
                          </div>
                          {active
                            ? children.map((c, i) => {
                                const childTint = SM_CHILD_TINTS[i % SM_CHILD_TINTS.length]
                                return (
                                  <div
                                    key={c.id}
                                    onClick={(ev) => {
                                      ev.stopPropagation()
                                      setGroupSel(g.id)
                                      setChildSel(c.id)
                                    }}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 6,
                                      padding: '2px 5px 2px 18px',
                                      borderRadius: 5,
                                      cursor: 'pointer',
                                      background:
                                        childSel === c.id ? 'rgba(255, 209, 102, 0.1)' : 'transparent',
                                    }}
                                  >
                                    <span
                                      style={{
                                        width: 5,
                                        height: 5,
                                        flex: '0 0 auto',
                                        borderRadius: '50%',
                                        background: `rgb(${childTint})`,
                                        boxShadow: `0 0 5px rgba(${childTint}, 0.7)`,
                                      }}
                                    />
                                    <span
                                      style={{
                                        flex: '1 1 auto',
                                        minWidth: 0,
                                        fontSize: 10,
                                        whiteSpace: 'nowrap',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        color: childSel === c.id ? '#9461ac' : 'var(--ab-ink)',
                                      }}
                                    >
                                      {smShortText(c.label, 9)}
                                    </span>
                                    <span style={{ fontSize: 9, color: 'var(--ab-sub)' }}>{c.total}</span>
                                  </div>
                                )
                              })
                            : null}
                        </div>
                      )
                    })}
              </div>
              {detail ? (
                <div
                  key="detail"
                  className="ab-card ab-thin-scroll"
                  style={{
                    position: 'absolute',
                    right: 10,
                    top: 10,
                    width: 'min(240px, calc(100% - 20px))',
                    maxHeight: 'calc(100% - 20px)',
                    overflowY: 'auto',
                    overflowX: 'hidden',
                    zIndex: 4,
                    margin: 0,
                    padding: '10px 12px',
                    borderRadius: 8,
                    background: 'var(--ab-card)',
                    border: '1px solid rgba(120, 160, 220, 0.28)',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
                    backdropFilter: 'blur(6px)',
                  }}
                >
                  <div
                    className="ab-flex"
                    style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}
                  >
                    <strong style={{ fontSize: 12, lineHeight: 1.5 }}>{detail.text}</strong>
                    <span
                      onClick={() => {
                        setDetail(null)
                        setSel(null)
                        setEdit(null)
                      }}
                      title="关闭"
                      style={{
                        flex: '0 0 auto',
                        cursor: 'pointer',
                        color: 'var(--ab-sub)',
                        fontSize: 14,
                        lineHeight: 1,
                      }}
                    >
                      ×
                    </span>
                  </div>
                  <div className="ab-muted ab-small" style={{ margin: '6px 0' }}>
                    {`层级 ${TIER_LABEL[detail.tier] || '长期'} · 清晰度 ${Math.round((detail.brightness || 0) * 100)}% · 重要度 ${Math.round((detail.importance || 0) * 100)}%` +
                      (detail.aboutName ? ` · 关于 ${detail.aboutName}` : '') +
                      (detail.cluster ? ` · 星团 ${detail.cluster}` : '')}
                  </div>
                  <div className="ab-flex" style={{ gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                    <Btn small onClick={() => post('/memory/graph/review', { id: detail.id }, '已复习')}>
                      还记得
                    </Btn>
                    <Btn
                      small
                      onClick={() =>
                        post('/memory/graph/tier', { id: detail.id, tier: 'short' }, '已改为临时')
                      }
                    >
                      临时
                    </Btn>
                    <Btn
                      small
                      onClick={() =>
                        post('/memory/graph/tier', { id: detail.id, tier: 'long' }, '已改为长期')
                      }
                    >
                      长期
                    </Btn>
                    <Btn
                      small
                      onClick={() =>
                        post('/memory/graph/tier', { id: detail.id, tier: 'core' }, '已改为永久')
                      }
                    >
                      永久
                    </Btn>
                    {detail.archivedAt || detail.invalidAt ? (
                      <Btn small onClick={() => post('/memory/graph/restore', { id: detail.id }, '已恢复')}>
                        恢复
                      </Btn>
                    ) : null}
                    <Btn
                      small
                      onClick={() => setEdit({ text: detail.text, importance: detail.importance ?? 0.5 })}
                    >
                      编辑
                    </Btn>
                    <Btn
                      small
                      kind="danger"
                      onClick={() => post('/memory/graph/remove', { id: detail.id }, '已删除')}
                    >
                      删除
                    </Btn>
                  </div>
                  {edit ? (
                    <div style={{ marginTop: 8 }}>
                      <div className="ab-flex" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <input
                          className="ab-input"
                          style={{ flex: '1 1 140px', fontSize: 11 }}
                          value={edit.text}
                          onChange={(e) => setEdit({ ...edit, text: e.target.value })}
                        />
                        <input
                          className="ab-input sm"
                          type="number"
                          min={0}
                          max={1}
                          step={0.05}
                          style={{ width: 64 }}
                          value={edit.importance}
                          onChange={(e) => setEdit({ ...edit, importance: Number(e.target.value) || 0 })}
                        />
                        <Btn
                          small
                          onClick={async () => {
                            if (!edit.text.trim()) {
                              toast('内容不能为空', 'err')
                              return
                            }
                            const r = await post(
                              '/memory/graph/update',
                              {
                                id: detail.id,
                                patch: { text: edit.text.trim(), importance: edit.importance },
                              },
                              '已修改',
                            )
                            if (r.ok) setEdit(null)
                          }}
                        >
                          保存
                        </Btn>
                        <Btn small onClick={() => setEdit(null)}>
                          取消
                        </Btn>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>,
            busy ? (
              <div key="busy" className="ab-muted ab-small" style={{ marginTop: 6 }}>
                正在计算星图布局…
              </div>
            ) : null,
            // 绘制异常时把原因直接显示出来，别再让用户对着空画布猜
            drawErr ? (
              <div key="drawnote" className="ab-note err" style={{ marginTop: 8 }}>
                {'星图绘制失败：' + drawErr + '（下面的星星列表仍可用）'}
              </div>
            ) : null,

            // 新增（清单已经收进画布左上角，这里不再重复列一遍）
            <div key="add" style={{ marginTop: 10 }}>
              <div className="ab-section-title">在星图上加一颗</div>
              <AddStarForm post={post} />
            </div>,
          ]}
    </Card>
  )
}

/** 星图里新增一颗星的小表单。 */

function AddStarForm({ post }) {
  const [text, setText] = useState('')
  const [imp, setImp] = useState(0.5)
  const [tier, setTier] = useState('long')
  return (
    <div className="ab-flex" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      <input
        className="ab-input"
        style={{ flex: '1 1 200px' }}
        placeholder="加一条记忆…"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <input
        className="ab-input sm"
        type="number"
        min={0}
        max={1}
        step={0.05}
        style={{ width: 80 }}
        value={imp}
        onChange={(e) => setImp(Number(e.target.value) || 0)}
      />
      <select className="ab-input sm" value={tier} onChange={(e) => setTier(e.target.value)}>
        {[
          ['short', '临时'],
          ['long', '长期'],
          ['core', '永久'],
        ].map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
      <Btn
        small
        onClick={async () => {
          if (!text.trim()) return
          await post('/memory/graph/add', { text: text.trim(), importance: imp, tier })
          setText('')
        }}
      >
        加上去
      </Btn>
    </div>
  )
}

export * from '../../../../client/tabs/memory/starmap-data.ts'
export { smDraw, StarMap, AddStarForm }
