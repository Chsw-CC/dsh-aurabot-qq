import { SM_REGION, SM_TIER_LABEL, SM_EDGE_WHITE, SM_CHILD_TINTS, SM_GROUP_TINTS, smClamp, smStarMatches, smTintMapOf, smShortText, SM_DUST, SM_FLOW } from './starmap-data.ts'

export function smDraw(ctx, { W, H, stars, layout, stats, edges, view, opt, bgCanvas, glowCanvas, hover, labelBoxes, labelSeen, now }) {
  const layoutGroups = (layout && layout.groups) || []
  const boxHit = (x, y, w, h) => labelBoxes.current.some((b) => Math.abs(b.x - x) < (b.w + w) / 2 && Math.abs(b.y - y) < (b.h + h) / 2)

  // ── 背景层：只在尺寸变化时重画 ──
  if (bgCanvas.width !== W || bgCanvas.height !== H) {
    bgCanvas.width = W
    bgCanvas.height = H
    const bg = bgCanvas.getContext('2d')
    bg.fillStyle = '#f5f1fa'
    bg.fillRect(0, 0, W, H)
    for (const [x, y, r, cr, cg, cb, alpha] of [[0.3, 0.28, 0.55, 72, 98, 210, 0.18], [0.74, 0.2, 0.4, 132, 74, 186, 0.12], [0.58, 0.8, 0.6, 40, 112, 168, 0.1]]) {
      const g = bg.createRadialGradient(x * W, y * H, 0, x * W, y * H, r * Math.min(W, H))
      g.addColorStop(0, `rgba(${cr},${cg},${cb},${alpha})`)
      g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`)
      bg.fillStyle = g
      bg.fillRect(0, 0, W, H)
    }
    for (const d of SM_DUST) {
      bg.fillStyle = `rgba(150,180,230,${0.05 + d.size * 0.1})`
      bg.fillRect(d.x * W, d.y * H, d.size, d.size)
    }
  }
  ctx.drawImage(bgCanvas, 0, 0, W, H)
  if (opt.motion) {
    // 背景不逐帧闪：星尘固定亮度，流动星场只保留很慢的漂移。
    for (let i = 0; i < SM_DUST.length; i += 5) {
      const d = SM_DUST[i]
      ctx.fillStyle = 'rgba(190,214,245,0.16)'
      ctx.fillRect(d.x * W, d.y * H, 1.2, 1.2)
    }
    const T = now * 0.001
    for (const f of SM_FLOW) {
      const x = (((f.x + T * f.speed * 0.35) % 1) + 1) % 1
      const y = (((f.y + T * f.speed * 0.1) % 1) + 1) % 1
      const alpha = 0.1 + 0.16 * f.z
      const px = x * W
      const py = y * H
      if (f.z > 0.9 && f.size > 1.2) {
        ctx.strokeStyle = `rgba(190,214,245,${alpha * 0.3})`
        ctx.lineWidth = 0.7
        ctx.beginPath()
        ctx.moveTo(px, py)
        ctx.lineTo(px - f.speed * W * 0.2, py - f.speed * H * 0.05)
        ctx.stroke()
      }
      ctx.fillStyle = f.warm ? `rgba(255,226,190,${alpha})` : `rgba(190,214,245,${alpha})`
      ctx.fillRect(px, py, f.size, f.size)
    }
  }

  const R = (layout && layout.radius) || 470
  const camZ = R * 3 * view.camScale
  const cyw = Math.cos(view.yaw), syw = Math.sin(view.yaw)
  const cp = Math.cos(view.pitch), sp = Math.sin(view.pitch)
  const focal = Math.min(W, H) * 0.95
  const project = (p) => {
    const worldX = p.x - view.cam.x
    const worldY = p.y - view.cam.y
    const worldZ = p.z - view.cam.z
    const x1 = worldX * cyw + worldZ * syw
    const z1 = -worldX * syw + worldZ * cyw
    const y2 = worldY * cp - z1 * sp
    const z2 = worldY * sp + z1 * cp
    const depth = camZ - z2
    if (depth < 60) return null
    const k = focal * view.zoom / depth
    return { x: W / 2 + x1 * k, y: H / 2 - y2 * k, k, depth, t: smClamp((z2 / R + 1) / 2, 0, 1) }
  }
  const proj = new Map()
  for (const star of stars) { const p = project(star); if (p) proj.set(star.id, p) }
  // 局部深度因子：project 里的 p.t 是「归一化到整个星图半径」的深度，聚焦到某个
  // 子星云后，前后星星的 t 差异只有零点零几，近大远小/深度雾几乎失效，所以放大也
  // 分不清前后两层。这里按当前视野里实际的最近/最远距离重新归一化出 td（1=近、0=远）。
  let minDepth = Infinity, maxDepth = -Infinity
  for (const p of proj.values()) { if (p.depth < minDepth) minDepth = p.depth; if (p.depth > maxDepth) maxDepth = p.depth }
  const depthSpan = Math.max(1, maxDepth - minDepth)
  for (const p of proj.values()) p.td = smClamp((maxDepth - p.depth) / depthSpan, 0, 1)
  // clip=true 时：端点即使跑出画面，也拉回边界外一点继续画，而不是返回 null。
  // 选中某颗星时它的连线常常连到别的子星云/星团（可能在画面外），
  // 若按老逻辑丢弃整条边，用户就看不出这颗星和外面还有连接。
  const edgeEndpoint = (id, clip = false) => {
    const p = proj.get(id)
    if (!p) return null
    const off = p.x < -40 || p.x > W + 40 || p.y < -30 || p.y > H + 30
    if (!off) return p
    if (!clip) return null
    return { x: smClamp(p.x, -24, W + 24), y: smClamp(p.y, -24, H + 24), k: p.k, depth: p.depth, t: p.t }
  }

  const groupTints = smTintMapOf(layoutGroups)
  const starsById = new Map(stars.map((s) => [s.id, s]))
  const nowMs = Date.now()
  const active = Boolean(String(opt.query || '').trim() || opt.typeFilter || opt.quickFilter || opt.tierFilter)
  const matchedIds = new Set(active ? stars.filter((s) => (!opt.tierFilter || (s.tier === opt.tierFilter && !s.archivedAt)) && smStarMatches(s, opt.query, opt.typeFilter, opt.quickFilter, nowMs)).map((s) => s.id) : [])
  const matchedClusters = new Set()
  const clusterRanked = new Map()
  const childRanked = new Map()
  const rankOf = (s) => smClamp(Number(s.hits) || 0, 0, 60) / 60 * 0.62 + smClamp(s.brightness, 0, 1) * 0.24 + smClamp(s.importance, 0, 1) * 0.14
  for (const s of stars) {
    if (active && matchedIds.has(s.id) && s.cluster) matchedClusters.add(s.cluster)
    const rank = rankOf(s)
    const list = clusterRanked.get(s.cluster) || []
    list.push({ id: s.id, rank })
    clusterRanked.set(s.cluster, list)
    if (s.child) {
      const cl = childRanked.get(s.child) || []
      cl.push({ id: s.id, rank })
      childRanked.set(s.child, cl)
    }
  }
  for (const list of clusterRanked.values()) list.sort((a, b) => b.rank - a.rank || (a.id < b.id ? -1 : 1))
  for (const list of childRanked.values()) list.sort((a, b) => b.rank - a.rank || (a.id < b.id ? -1 : 1))
  const childTints = new Map()
  for (const g of layoutGroups) (g.childClusters || []).forEach((child, i) => childTints.set(child.id, SM_CHILD_TINTS[i % SM_CHILD_TINTS.length]))
  const colorOf = (s) => {
    const tint = s.child ? childTints.get(s.child) : ''
    return tint ? `rgb(${tint})` : (SM_REGION[s.region] || SM_REGION.knowledge).color
  }
  const highlightIds = new Set()
  for (const g of layoutGroups) {
    const children = g.childClusters || []
    if (children.length) for (const child of children) (childRanked.get(child.id) || []).slice(0, 3).forEach((e) => highlightIds.add(e.id))
    else (clusterRanked.get(g.id) || []).slice(0, 5).forEach((e) => highlightIds.add(e.id))
  }
  for (const s of stars) if (s.tier === 'core') highlightIds.add(s.id)
  const starOrder = [...stars].sort((a, b) => {
    const tierOf = (s) => (s.tier === 'core' ? 3 : highlightIds.has(s.id) ? 2 : 1)
    const ta = a.invalidAt ? 0 : tierOf(a)
    const tb = b.invalidAt ? 0 : tierOf(b)
    return ta - tb || (a.id < b.id ? -1 : 1)
  })
  const edgeAllowed = (e) => (opt.edgeKinds || []).includes(e.kind)
  const edgeIndex = new Map()
  const idleEdges = !opt.edgeOn ? [] : opt.edgeMode === 'focus' ? []
    : (edges || []).filter(edgeAllowed).slice(0, opt.edgeMode === 'subtle' ? Math.min(opt.edgeMax, 40) : opt.edgeMax)
  for (const e of (edges || [])) {
    if (!edgeAllowed(e)) continue
    if (!edgeIndex.has(e.a)) edgeIndex.set(e.a, [])
    if (!edgeIndex.has(e.b)) edgeIndex.set(e.b, [])
    edgeIndex.get(e.a).push(e)
    edgeIndex.get(e.b).push(e)
  }
  const edgeFocusId = opt.selected || hover.current
  const edgeList = !opt.edgeOn ? [] : active ? (edges || []).filter((e) => edgeAllowed(e) && matchedIds.has(e.a) && matchedIds.has(e.b)) : edgeFocusId ? (edgeIndex.get(edgeFocusId) || []) : idleEdges
  const zoomGain = smClamp(view.zoom, 0.55, 3)
  const edgeWidth = smClamp(0.35 + 0.25 * zoomGain, 0.35, 1.1)
  const baseAlpha = active ? 0.2 : edgeFocusId ? 0.35 : 0.06 * (opt.edgeMode === 'subtle' ? 0.6 : 1)
  for (const e of edgeList) {
    // 选中/悬停时启用裁剪：连线的一端跑出画面，也要画到边缘，不能整条断掉。
    const a = edgeEndpoint(e.a, Boolean(edgeFocusId)), b = edgeEndpoint(e.b, Boolean(edgeFocusId))
    if (!a || !b) continue
    const alpha = smClamp(baseAlpha * zoomGain * (opt.edgeStrength || 1), 0, 0.65)
    if (alpha <= 0) continue
    ctx.strokeStyle = `rgba(${SM_EDGE_WHITE}, ${alpha})`
    ctx.lineWidth = edgeWidth
    ctx.setLineDash([])
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
  }
  ctx.setLineDash([])

  // ── 半分辨率辉光层模拟 bloom ──
  if (opt.glow && typeof ctx.filter === 'string') {
    const gw = Math.max(160, Math.floor(W / 2))
    const gh = Math.max(170, Math.floor(H / 2))
    if (glowCanvas.width !== gw || glowCanvas.height !== gh) { glowCanvas.width = gw; glowCanvas.height = gh }
    const gc = glowCanvas.getContext('2d')
    gc.setTransform(1, 0, 0, 1, 0, 0)
    gc.clearRect(0, 0, gw, gh)
    gc.setTransform(0.5, 0, 0, 0.5, 0, 0)
    for (const s of stars) {
      if (s.invalidAt) continue
      const lit = highlightIds.has(s.id) || s.id === opt.selected || s.id === hover.current || (active && matchedIds.has(s.id))
      if (!lit) continue
      const p = proj.get(s.id)
      if (!p) continue
      if (p.x < -40 || p.x > W + 40 || p.y < -30 || p.y > H + 30) continue
      const b = smClamp(s.brightness, 0, 1)
      const radius = 8 + b * 6
      const grad = gc.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius)
      grad.addColorStop(0, colorOf(s))
      grad.addColorStop(1, 'transparent')
      gc.globalAlpha = p.t * (0.22 + 0.55 * b)
      gc.fillStyle = grad
      gc.beginPath()
      gc.arc(p.x, p.y, radius, 0, Math.PI * 2)
      gc.fill()
    }
    const centerR = Math.max(22, Math.min(W, H) * 0.05)
    const coreGrad = gc.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, centerR)
    coreGrad.addColorStop(0, 'rgba(148, 97, 172, 0.7)')
    coreGrad.addColorStop(1, 'rgba(148, 97, 172, 0)')
    gc.globalAlpha = 1
    gc.fillStyle = coreGrad
    gc.beginPath()
    gc.arc(W / 2, H / 2, centerR, 0, Math.PI * 2)
    gc.fill()
    gc.globalAlpha = 1
    ctx.save()
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 0.85
    ctx.drawImage(glowCanvas, 0, 0, W, H)
    ctx.restore()
  }

  // ── 星团光环、层级射线、辐条、核心星 ──
  const font = '-apple-system, "Noto Sans SC", sans-serif'
  ctx.textAlign = 'center'
  const groupHits = []
  for (const group of layoutGroups) {
    const p = project(group)
    if (!p) continue
    if (p.x < -60 || p.x > W + 60 || p.y < -40 || p.y > H + 40) continue
    const fs = Math.round(smClamp(10 + p.t * 3, 10, 13))
    ctx.font = `${fs}px ${font}`
    const fading = group.id === 'fading'
    const archived = group.id === 'archived'
    const tint = fading ? '255, 190, 122' : archived ? '139, 147, 167' : (groupTints.get(group.id) || SM_GROUP_TINTS[0])
    const rr = (group.r || 0) * p.k
    const groupActive = opt.groupSelected === group.id || opt.hoverGroup === group.id
    ctx.globalAlpha = groupActive ? 0.2 + 0.12 * p.t : (archived ? 0.03 : 0.04 + 0.05 * p.t)
    ctx.strokeStyle = `rgba(${tint},1)`
    ctx.lineWidth = groupActive ? 1.3 : 1
    ctx.beginPath()
    ctx.moveTo(W / 2, H / 2)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    if (rr > 4) {
      ctx.globalAlpha = groupActive ? 0.26 + 0.24 * p.t : (fading ? 0.12 : archived ? 0.06 : 0.05) + 0.1 * p.t
      ctx.strokeStyle = groupActive ? '#9461ac' : fading ? '#ffbe7a' : archived ? '#8b93a7' : `rgb(${tint})`
      ctx.lineWidth = groupActive ? 1.8 : 1
      ctx.setLineDash(fading || archived ? [5, 5] : [])
      ctx.beginPath()
      ctx.arc(p.x, p.y, rr, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
      if (!fading && !archived && rr > 12) {
        ctx.globalAlpha = (groupActive ? 0.22 : 0.06) * (0.5 + 0.5 * p.t)
        ctx.setLineDash([2, 5])
        ctx.beginPath()
        ctx.arc(p.x, p.y, rr * 1.12, 0, Math.PI * 2)
        ctx.stroke()
        ctx.setLineDash([])
      }
      ctx.globalAlpha = 1
    }
    const spokes = (clusterRanked.get(group.id) || []).filter((e) => proj.has(e.id)).slice(0, 5)
    for (const entry of spokes) {
      const spp = proj.get(entry.id)
      ctx.globalAlpha = (0.07 + 0.1 * p.t) * (groupActive ? 2 : 1)
      ctx.strokeStyle = `rgba(${tint},1)`
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(spp.x, spp.y)
      ctx.stroke()
    }
    const coreR = smClamp((2.6 + Math.log10(Math.max(10, group.total)) * 1.05) * smClamp(p.k / 0.35, 0.9, 2.4), 2.6, 14)
    ctx.globalAlpha = (groupActive ? 0.2 : 0.08) * p.t
    ctx.fillStyle = `rgba(${tint},1)`
    ctx.beginPath()
    ctx.arc(p.x, p.y, coreR * 2.6, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalAlpha = 0.9 * p.t
    ctx.beginPath()
    ctx.arc(p.x, p.y, coreR, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalAlpha = 0.95 * p.t
    ctx.fillStyle = '#6e497e'
    ctx.beginPath()
    ctx.arc(p.x, p.y, coreR * 0.42, 0, Math.PI * 2)
    ctx.fill()
    // 命中圈盖到虚线环（rr*1.12）之外一点，否则点星团边缘那圈虚线/子星云外延
    // 的空白会掉进「点空白」分支，把视角整个重置掉。
    groupHits.push({ id: group.id, x: p.x, y: p.y, r: Math.max(14, rr * 1.15), point: group })
  }

  // ── 星团标签：按团大小定优先级，避让带粘滞，避免旋转时一闪一闪 ──
  const labelGroups = [...layoutGroups].sort((a, b) => (b.total || 0) - (a.total || 0) || (a.id < b.id ? -1 : 1))
  for (const group of labelGroups) {
    const p = project(group)
    if (!p) continue
    if (p.x < -60 || p.x > W + 60 || p.y < -40 || p.y > H + 40) continue
    const fs = Math.round(smClamp(10 + p.t * 3, 10, 13))
    ctx.font = `${fs}px ${font}`
    const fading = group.id === 'fading'
    const archived = group.id === 'archived'
    const tint = fading ? '255, 190, 122' : archived ? '139, 147, 167' : (groupTints.get(group.id) || SM_GROUP_TINTS[0])
    const rr = (group.r || 0) * p.k
    const hot = matchedClusters.has(group.id) || opt.groupSelected === group.id || opt.hoverGroup === group.id
    const text = `${group.label} · ${group.total}`
    const lx = smClamp(p.x, 50, W - 50)
    const ly = smClamp(p.y - Math.max(14, rr * 0.62), 14, H - 8)
    const tw = ctx.measureText(text).width + 8
    const bh = fs + 3
    const boxTop = ly - fs + 2
    const collided = boxHit(lx, boxTop + bh / 2, tw, bh)
    if (collided && !hot) {
      const lastSeen = labelSeen.current.get(group.id) || 0
      if (now - lastSeen > 1200) continue
    }
    const fade = collided ? 0.55 : 1
    ctx.globalAlpha = fade
    ctx.fillStyle = `rgba(5, 10, 20, ${(0.35 + 0.3 * p.t) * fade})`
    ctx.fillRect(lx - tw / 2, boxTop, tw, bh)
    ctx.fillStyle = hot ? `rgba(255, 209, 102, ${(0.5 + 0.45 * p.t) * fade})`
      : fading ? `rgba(255, 190, 122, ${(0.3 + 0.6 * p.t) * fade})`
        : archived ? `rgba(139, 147, 167, ${(0.25 + 0.5 * p.t) * fade})`
          : `rgba(${tint}, ${(0.4 + 0.55 * p.t) * fade})`
    ctx.fillText(text, lx, ly)
    ctx.globalAlpha = 1
    labelBoxes.current.push({ x: lx, y: boxTop + bh / 2, w: tw, h: bh })
    labelSeen.current.set(group.id, now)
  }
  ctx.textAlign = 'center'
  ctx.globalAlpha = 1

  // ── 团内子星云 ──
  const childHits = []
  for (const group of layoutGroups) {
    const children = group.childClusters || []
    if (!children.length) continue
    if (opt.groupSelected && opt.groupSelected !== group.id && opt.hoverGroup !== group.id) continue
    const groupActive = opt.groupSelected === group.id || opt.hoverGroup === group.id
    const childFade = groupActive ? 1 : smClamp((view.zoom - 1.02) / 0.55, 0, 1)
    if (!groupActive && childFade <= 0.01) continue
    const groupP = project(group)
    const groupTint = groupTints.get(group.id) || SM_GROUP_TINTS[0]
    children.forEach((child, index) => {
      const point = { x: group.x + child.x, y: group.y + child.y, z: group.z + child.z }
      const p = project(point)
      if (!p) return
      if (p.x < -50 || p.x > W + 50 || p.y < -40 || p.y > H + 40) return
      const rr = Math.max(2, child.r * p.k)
      const tint = SM_CHILD_TINTS[index % SM_CHILD_TINTS.length]
      const chosen = opt.groupSelected === group.id && opt.groupChild === child.id
      if (groupActive && groupP) {
        ctx.globalAlpha = (chosen ? 0.42 : 0.2) * p.t
        ctx.strokeStyle = `rgba(${groupTint},1)`
        ctx.lineWidth = chosen ? 1.6 : 1.1
        ctx.beginPath()
        ctx.moveTo(groupP.x, groupP.y)
        ctx.lineTo(p.x, p.y)
        ctx.stroke()
      }
      ctx.globalAlpha = (groupActive ? 0.06 + 0.1 * p.t : 0.03) * childFade
      ctx.fillStyle = `rgba(${tint},1)`
      ctx.beginPath()
      ctx.arc(p.x, p.y, rr * 1.35, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = (chosen ? 0.55 : groupActive ? 0.24 : 0.12) * childFade
      ctx.strokeStyle = chosen ? '#9461ac' : `rgb(${tint})`
      ctx.lineWidth = chosen ? 1.8 : 1
      ctx.beginPath()
      ctx.arc(p.x, p.y, rr, 0, Math.PI * 2)
      ctx.stroke()
      const coreR = smClamp(rr * 0.22, 1.6, 7)
      ctx.globalAlpha = (chosen ? 0.28 : 0.12) * p.t * childFade
      ctx.fillStyle = `rgba(${tint},1)`
      ctx.beginPath()
      ctx.arc(p.x, p.y, coreR * 3.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 0.8 * p.t * childFade
      ctx.beginPath()
      ctx.arc(p.x, p.y, coreR, 0, Math.PI * 2)
      ctx.fill()
      if (groupActive) {
        const kids = (childRanked.get(child.id) || []).filter((e) => proj.has(e.id)).slice(0, 6)
        ctx.strokeStyle = `rgba(${tint},1)`
        ctx.lineWidth = 1
        for (const entry of kids) {
          const kp = proj.get(entry.id)
          ctx.globalAlpha = (chosen ? 0.26 : 0.12) * p.t
          ctx.beginPath()
          ctx.moveTo(p.x, p.y)
          ctx.lineTo(kp.x, kp.y)
          ctx.stroke()
        }
      }
      if (childFade > 0.15) childHits.push({ id: child.id, group: group.id, x: p.x, y: p.y, r: Math.max(14, rr), point })
      if (groupActive) {
        const text = `${child.label} · ${child.total}`
        ctx.globalAlpha = 1
        ctx.font = `${Math.round(smClamp(9 + p.t * 2, 9, 11))}px ${font}`
        const tw = ctx.measureText(text).width + 8
        const ly = smClamp(p.y - rr - 8, 12, H - 10)
        const boxTop = ly - 9
        if (!chosen && boxHit(p.x, boxTop + 6, tw, 14)) return
        ctx.fillStyle = 'rgba(5,10,20,0.66)'
        ctx.fillRect(p.x - tw / 2, boxTop, tw, 14)
        ctx.fillStyle = chosen ? 'rgba(255,209,102,0.95)' : `rgba(${tint},0.82)`
        ctx.fillText(text, p.x, ly)
        labelBoxes.current.push({ x: p.x, y: boxTop + 6, w: tw, h: 14 })
      }
    })
  }
  ctx.globalAlpha = 1
  ctx.textAlign = 'center'

  // ── 星点 ──
  const kBase = focal / (R * 3)
  const starLabelAlpha = smClamp((view.zoom - 1.75) / 0.55, 0, 1)
  const hits = []
  const labelCandidates = []
  const huge = stars.length > 6000 && view.zoom < 1.7
  const paintStar = (star, p, emphasized) => {
    const matched = active && matchedIds.has(star.id)
    const dim = active && !matched
    const isFocus = star.id === opt.selected || star.id === hover.current
    const b = smClamp(star.brightness, 0, 1)
    const hitLevel = smClamp(Math.log1p(Math.max(0, Number(star.hits) || 0)) / 4.2, 0, 1)
    const lit = highlightIds.has(star.id)
    const tier = star.tier === 'short' || star.tier === 'core' ? star.tier : 'long'
    const mag = Math.max(0.35, p.k / kBase)
    const baseR = 0.95 + 0.3 * b + 0.3 * hitLevel + (lit ? 0.55 : 0) + (tier === 'core' ? 0.3 : 0)
    const r = smClamp(baseR * Math.pow(mag, 0.46) * (0.55 + 0.45 * (p.td ?? p.t)), 0.9, 6.5)
    const depthFade = 0.72 + 0.28 * p.t
    const color = colorOf(star)
    if (dim) {
      ctx.globalAlpha = 0.1 * p.t
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(p.x, p.y, Math.max(0.8, r * 0.8), 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
      // 变暗但**仍然可点**：筛选只是视觉提示，不该让没被选中的星失联
      // （用户反馈「自己的经历点不开详细」就是被这行 return 挡掉的）
      hits.push({ id: star.id, x: p.x, y: p.y, r: Math.max(9, r + 5) })
      return
    }
    if (star.invalidAt) {
      // 已归档/已过时的星：老版本 alpha 0.5~0.85，这里原来 0.3 太淡，
      // 灰蓝虚线环 + 实心点几乎融进背景，用户反馈「已归档看不清」。
      const ar = Math.max(1.7, r)
      ctx.globalAlpha = smClamp(0.5 + 0.3 * p.t, 0, 0.85)
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(p.x, p.y, ar, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = smClamp(0.3 + 0.3 * p.t, 0, 0.65)
      ctx.strokeStyle = 'rgba(190, 200, 218, 0.9)'
      ctx.lineWidth = 1
      ctx.setLineDash([2, 2])
      ctx.beginPath()
      ctx.arc(p.x, p.y, ar + 2.4, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.globalAlpha = 1
      hits.push({ id: star.id, x: p.x, y: p.y, r: Math.max(10, r + 6) })
      return
    }
    if (huge && !lit && !isFocus && !matched) {
      ctx.globalAlpha = smClamp(p.t * 0.3, 0, 0.3)
      ctx.fillStyle = color
      ctx.fillRect(p.x, p.y, 1.2, 1.2)
      ctx.globalAlpha = 1
      return
    }
    if (lit || isFocus || matched) {
      ctx.globalAlpha = (0.04 + 0.09 * b) * p.t * depthFade
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(p.x, p.y, r * 2.2, 0, Math.PI * 2)
      ctx.fill()
    }
    const sizeAlpha = smClamp(r / 2.4, 0.62, 1)
    // 深度雾：用局部深度因子 td（1=近、0=远）做近亮远淡。之前用全局 p.t，聚焦后
    // 前后星星的 t 差异几乎为 0，分不清层次；td 按当前视野最近/最远重新归一化后，
    // 前后层在放大时也能看出深浅。下限从 0.3 降到 0.12，让远处真正雾化（近处仍亮）。
    const depthFog = smClamp(Math.pow(p.td ?? p.t, 1.4), 0, 1)
    const rawAlpha = depthFog * (0.35 + 0.45 * b) * depthFade * sizeAlpha
    ctx.globalAlpha = smClamp(rawAlpha, 0.12, 0.95)
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
    ctx.fill()
    if (isFocus) {
      const len = r * 4 + 3
      ctx.globalAlpha = smClamp(0.3 * p.t, 0, 0.4)
      ctx.strokeStyle = '#9461ac'
      ctx.lineWidth = 0.9
      ctx.beginPath()
      ctx.moveTo(p.x - len, p.y)
      ctx.lineTo(p.x + len, p.y)
      ctx.moveTo(p.x, p.y - len)
      ctx.lineTo(p.x, p.y + len)
      ctx.stroke()
    }
    if (isFocus || matched) {
      ctx.globalAlpha = (emphasized ? 0.95 : 0.8) * p.t
      ctx.strokeStyle = '#9461ac'
      ctx.lineWidth = emphasized ? 1.6 : 1.1
      ctx.beginPath()
      ctx.arc(p.x, p.y, r + (emphasized ? 5 : 4), 0, Math.PI * 2)
      ctx.stroke()
    } else if (tier === 'core') {
      // 永久记忆：金色常亮环，不随清晰度变暗。
      ctx.globalAlpha = 0.42 * p.t
      ctx.strokeStyle = '#9461ac'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.arc(p.x, p.y, r + 3, 0, Math.PI * 2)
      ctx.stroke()
    } else if (tier === 'short') {
      // 临时候选：虚线细环，提醒它随时可能被归档。
      ctx.globalAlpha = 0.32 * p.t
      ctx.strokeStyle = color
      ctx.lineWidth = 1
      ctx.setLineDash([2, 2])
      ctx.beginPath()
      ctx.arc(p.x, p.y, r + 2, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
    }
    ctx.globalAlpha = 1
    // 所有星都注册命中区：原来 < 2.05 的不登记，导致暗淡的小星星（久远/低重要度的
    // 记忆，比如自己过去的经历）根本点不开详情。命中半径统一给到 9px 兜底。
    hits.push({ id: star.id, x: p.x, y: p.y, r: Math.max(9, r + 5) })
    if (!star.invalidAt && starLabelAlpha > 0 && b >= 0.3) {
      labelCandidates.push({ star, x: p.x, y: p.y, r, rank: rankOf(star) + (isFocus ? 5 : 0) })
    }
  }
  const deferred = []
  for (const star of starOrder) {
    const p = proj.get(star.id)
    if (!p) continue
    if (p.x < -40 || p.x > W + 40 || p.y < -30 || p.y > H + 30) continue
    if (star.id === opt.selected || star.id === hover.current || (active && matchedIds.has(star.id))) {
      deferred.push([star, p])
      continue
    }
    paintStar(star, p, false)
  }
  for (const [star, p] of deferred) paintStar(star, p, true)

  // ── 记忆中枢：太阳状核心，脉冲 + 十条光线 ──
  // 它固定画在画面正中心。聚焦某个星团时星团也被挪到正中心，
  // 两者会完全重叠——看起来就像「点星团结果聚焦到了记忆中枢」。
  // 所以选中星团时把中枢淡出。注意这里必须用 opt.groupSelected，
  // smDraw 是独立函数，没有组件里的 groupSel 变量。
  const hubFade = opt.groupSelected ? 0 : smClamp((view.camScale - 0.55) / 0.3, 0, 1)
  const pulse = opt.motion ? 1 + Math.sin(now * 0.0007) * 0.018 : 1
  const hubR = Math.max(7, Math.min(W, H) * 0.016) * pulse
  if (opt.motion && hubFade > 0) {
    for (let i = 0; i < 10; i += 1) {
      const angle = now * 0.00002 + i * Math.PI / 5
      const len = hubR * (2.6 + (i % 4) * 0.5)
      ctx.globalAlpha = 0.5 * hubFade
      ctx.strokeStyle = `rgba(255, 209, 102, ${0.05 + (i % 3) * 0.025})`
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(W / 2 + Math.cos(angle) * hubR * 1.2, H / 2 + Math.sin(angle) * hubR * 1.2)
      ctx.lineTo(W / 2 + Math.cos(angle) * len, H / 2 + Math.sin(angle) * len)
      ctx.stroke()
    }
  }
  ctx.globalAlpha = 0.05 * hubFade
  ctx.fillStyle = '#9461ac'
  ctx.beginPath()
  ctx.arc(W / 2, H / 2, hubR * 4.6, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 0.12 * hubFade
  ctx.beginPath()
  ctx.arc(W / 2, H / 2, hubR * 2.4, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 0.55 * hubFade
  ctx.beginPath()
  ctx.arc(W / 2, H / 2, hubR * 1.45, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 0.95 * hubFade
  ctx.fillStyle = '#775383'
  ctx.beginPath()
  ctx.arc(W / 2, H / 2, hubR, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = hubFade
  if (hubFade > 0.02) {
    ctx.fillStyle = 'rgba(255, 231, 163, 0.9)'
    ctx.font = `13px ${font}`
    ctx.fillText('记忆中枢', W / 2, H / 2 - hubR - 12)
    ctx.fillStyle = 'rgba(255, 231, 163, 0.45)'
    ctx.font = `11px ${font}`
    ctx.fillText(`${(stats && stats.total) || 0} 条记忆`, W / 2, H / 2 + hubR + 18)
  }

  // ── 放大后给清晰、重要的单星补标签 ──
  if (labelCandidates.length && starLabelAlpha > 0) {
    labelCandidates.sort((a, b) => b.rank - a.rank || (a.star.id < b.star.id ? -1 : 1))
    ctx.font = `11px ${font}`
    let shown = 0
    for (const item of labelCandidates) {
      if (shown >= 12) break
      const text = `${smShortText(item.star.aboutName || (item.star.tags && item.star.tags[0]) || '记忆', 10)} · ${Math.round(item.star.brightness * 100)}%`
      const width = ctx.measureText(text).width + 10
      const left = smClamp(item.x - width / 2, 6, W - width - 6)
      const top = smClamp(item.y + item.r + 6, 12, H - 21)
      if (boxHit(left + width / 2, top + 7, width, 15)) continue
      ctx.globalAlpha = starLabelAlpha
      ctx.fillStyle = 'rgba(255,255,255,0.88)'
      ctx.fillRect(left, top, width, 15)
      ctx.fillStyle = item.star.id === opt.selected ? '#754686' : '#55465f'
      ctx.textAlign = 'left'
      ctx.fillText(text, left + 5, top + 11)
      ctx.globalAlpha = 1
      labelBoxes.current.push({ x: left + width / 2, y: top + 7, w: width, h: 15 })
      shown += 1
    }
    ctx.textAlign = 'center'
  }

  const focus = hover.current || opt.selected
  const fp = focus ? proj.get(focus) : null
  const fs2: any = focus ? starsById.get(focus) : null
  if (fp && fs2) {
    ctx.font = `11px ${font}`
    const text = `${fs2.aboutName || '杂项'} · ${Math.round(fs2.brightness * 100)}%`
    const width = ctx.measureText(text).width + 12
    const left = smClamp(fp.x - width / 2, 6, W - width - 6)
    const top = fp.y > 32 ? fp.y - 26 : Math.min(H - 22, fp.y + 16)
    ctx.fillStyle = '#f7effb'
    ctx.fillRect(left, top, width, 18)
    ctx.fillStyle = '#53445c'
    ctx.textAlign = 'left'
    ctx.fillText(text, left + 6, top + 13)
  }
  ctx.globalAlpha = 0.38
  ctx.fillStyle = '#71667d'
  ctx.font = `11px ${font}`
  ctx.textAlign = 'left'
  ctx.fillText('拖拽旋转 · 滚轮缩放 · 点星/星团查看', 12, H - 12)
  ctx.fillText(
    opt.groupChild ? `子星云：${opt.groupChildLabel || ''}`
      : opt.tierFilter ? `只看${SM_TIER_LABEL[opt.tierFilter]}记忆 · ${matchedIds.size} 颗`
        : huge ? `大量记忆：${stars.length} 颗星，普通星点自动简化` : '全部星星常驻显示',
    12, H - 28,
  )
  ctx.textAlign = 'right'
  ctx.fillText(`×${view.zoom.toFixed(1)}`, W - 12, 18)
  ctx.fillText(`全部 ${stars.length} 颗`, W - 12, 34)
  ctx.globalAlpha = 1
  ctx.textAlign = 'center'
  return { hits, groupHits, childHits, project }
}
