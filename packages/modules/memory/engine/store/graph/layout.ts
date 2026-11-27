import { ARCHIVED_ID, ARCHIVED_LABEL, EVENT_ROOT_ID, EVENT_ROOT_LABEL, EVENT_ROOT_TAG, EXPERIENCE_PREFIX, FADING_ID, FADING_LABEL, FADING_THRESHOLD, GOLDEN, LAYOUT_VERSION, TYPE_ORDER, clamp, round3, timeOf } from './shared.ts'
import { brightness, grams, regionOf, similarity } from './model.ts'
import { groupLabelOf, fillRadiusOf, buildVisualChildren, childModulesOf, affiliationOf, canonicalHomeOf, experienceLabelOf, emptyGroup, addToGroup, makeGroup, absorb, mainTypeOf, topTagsOf, refreshLabel } from './groups.ts'

export function layoutGraph3d(items, options: Record<string, any> = {}) {
  const opts = options || {};
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  const prev: any = opts.prev && typeof opts.prev === 'object' ? opts.prev : null;
  const edges = Array.isArray(opts.edges) ? opts.edges : [];
  const list = Array.isArray(items) ? items.filter((item) => item?.id) : [];
  const itemsById = new Map(list.map((item) => [item.id, item]));
  const fadingSource = opts.fadingIds;
  const fadingIds = new Set(
    fadingSource instanceof Set || Array.isArray(fadingSource)
      ? [...fadingSource]
      : list.filter((item) => !item.invalidAt && !item.archivedAt && brightness(undefined, item, now) < FADING_THRESHOLD).map((item) => item.id),
  );
  const isFading = (item) => !item.invalidAt && !item.archivedAt && fadingIds.has(item.id);
  const total = list.length;
  const maxGroups = clamp(Math.round(8 + Math.sqrt(total) / 2.5), 8, 48);
  const minSize = clamp(Math.round(total / 250), 1, 6);
  const prevGroups: Map<string, any> = new Map((Array.isArray(prev?.groups) ? prev.groups : []).map((group) => [group.id, group] as [string, any]));
  // 布局算法升级后不再沿用旧坐标，但分组和子团迁移仍然参考旧的 clusters，
  // 这样升级只重排一次位置，历史归属不会丢。
  const reusePositions = prev?.version === LAYOUT_VERSION;
  const prevPositions: Record<string, any> = reusePositions && prev?.positions && typeof prev.positions === 'object' ? prev.positions : {};
  const prevClusters: Record<string, any> = prev?.clusters && typeof prev.clusters === 'object' ? prev.clusters : {};
  const prevChildOf: Record<string, any> = reusePositions && prev?.childOf && typeof prev.childOf === 'object' ? prev.childOf : {};
  const incremental = prevGroups.size > 0 && Object.keys(prevClusters).length > 0;

  // 1. 建组：首次布局按主归属建组；增量同步沿用旧星团，只给新星找归属。
  const groups: Map<string, any> = new Map();
  const groupOf = new Map();
  if (incremental) {
    const buckets = new Map();
    const bucketHome = new Map();
    for (const item of list) {
      const oldId = prevClusters[item.id];
      if (!oldId || !prevGroups.has(oldId)) continue;
      // 亮度跨过快忘阈值时重新归组：暗星进「快忘了」，复习变亮的星回原星团。
      if ((oldId === FADING_ID) !== isFading(item)) continue;
      // 历史子团（父id|tag:x）统一并回父团；事件按「和谁」拆成经历团，人物仍然按人物成团。
      const home = canonicalHomeOf(item, oldId);
      const bucket = buckets.get(home) || [];
      bucket.push(item.id);
      buckets.set(home, bucket);
      bucketHome.set(item.id, home);
    }
    for (const [id, ids] of buckets) {
      const old = prevGroups.get(id);
      // 老父团沿用自己的标签；新合并出来的父团用默认名，稍后 refreshLabel 会用记忆里的名字修正。
      const oldLabel = old?.label && !String(old.id).includes('|') && id !== EVENT_ROOT_ID ? old.label : '';
      const fixed = id === FADING_ID || id === ARCHIVED_ID || id === EVENT_ROOT_ID || id.startsWith(EXPERIENCE_PREFIX);
      const label = id === FADING_ID
        ? FADING_LABEL
        : oldLabel || (id.startsWith(EXPERIENCE_PREFIX) ? experienceLabelOf(id, itemsById, ids) : groupLabelOf(id));
      groups.set(id, makeGroup(id, label, ids, itemsById, now, fixed));
    }

    // 新星优先落进同主归属的旧团，哪怕这个人的旧团之前被合并过。
    const affCounts = new Map();
    for (const item of list) {
      const home = bucketHome.get(item.id);
      if (!home || home === FADING_ID || !groups.has(home)) continue;
      const aff = affiliationOf(item).id;
      let counts = affCounts.get(aff);
      if (!counts) { counts = new Map(); affCounts.set(aff, counts); }
      counts.set(home, (counts.get(home) || 0) + 1);
    }
    for (const item of list) {
      // 已经在 bucket 里加过、也登记过归属的星，直接沿用，不能再 add 一遍。
      const home = bucketHome.get(item.id);
      if (home) {
        groupOf.set(item.id, home);
        continue;
      }
      if (isFading(item)) {
        let group = groups.get(FADING_ID);
        if (!group) {
          group = emptyGroup(FADING_ID, FADING_LABEL, true);
          groups.set(FADING_ID, group);
        }
        addToGroup(group, item, now);
        groupOf.set(item.id, FADING_ID);
        continue;
      }
      const aff = affiliationOf(item);
      // affCounts 按主归属记录人数：person:u2 → { 某个旧团 id: 人数 }。
      // 旧团可能已被合并成别的 id，所以要取这个人最多的旧团，不能拿归属 id 当团 id 去查。
      let target = '';
      let bestCount = 0;
      const counts = affCounts.get(aff.id);
      if (counts) {
        for (const [gid, n] of counts) {
          if (n > bestCount || (n === bestCount && n > 0 && (!target || gid < target))) {
            bestCount = n;
            target = gid;
          }
        }
      }
      if (!target && groups.has(aff.id)) target = aff.id;
      if (target) {
        addToGroup(groups.get(target), item, now);
        groupOf.set(item.id, target);
      } else {
        const group = emptyGroup(aff.id, aff.label, Boolean(aff.fixedLabel));
        addToGroup(group, item, now);
        groups.set(aff.id, group);
        groupOf.set(item.id, aff.id);
      }
    }
  } else {
    for (const item of list) {
      if (isFading(item)) {
        let fading = groups.get(FADING_ID);
        if (!fading) {
          fading = emptyGroup(FADING_ID, FADING_LABEL, true);
          groups.set(FADING_ID, fading);
        }
        addToGroup(fading, item, now);
        groupOf.set(item.id, FADING_ID);
        continue;
      }
      const aff = affiliationOf(item);
      let group = groups.get(aff.id);
      if (!group) {
        group = emptyGroup(aff.id, aff.label, Boolean(aff.fixedLabel));
        groups.set(aff.id, group);
      }
      addToGroup(group, item, now);
      groupOf.set(item.id, group.id);
    }
  }

  const pairKey = (a, b) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);
  const cross = new Map();
  const bump = (a, b, weight) => {
    if (!a || !b || a === b || !weight) return;
    const key = pairKey(a, b);
    cross.set(key, (cross.get(key) || 0) + weight);
  };
  for (const edge of edges) {
    const a = groupOf.get(edge.a);
    const b = groupOf.get(edge.b);
    if (a && b) bump(a, b, Number(edge.weight) || 0.1);
  }

  // 2. 小组合并：初次布局还要把总团数收进 maxGroups；增量布局只合并极小的团，保持旧星稳定。
  let guard = 0;
  while (groups.size > 1 && guard < total + 8) {
    guard += 1;
    let smallest = null;
    for (const group of groups.values()) {
      if (group.id === FADING_ID || group.id === ARCHIVED_ID || group.id === EVENT_ROOT_ID) continue;
      const mergeSmall = group.size < minSize;
      const mergeMany = !incremental && groups.size > maxGroups;
      if (!mergeSmall && !mergeMany) continue;
      if (!smallest || group.size < smallest.size || (group.size === smallest.size && group.id < smallest.id)) smallest = group;
    }
    if (!smallest) break;

    let target = null;
    let bestWeight = -1;
    for (const other of groups.values()) {
      if (other === smallest || other.id === FADING_ID || other.id === ARCHIVED_ID || other.id === EVENT_ROOT_ID) continue;
      const weight = cross.get(pairKey(smallest.id, other.id)) || 0;
      if (weight > bestWeight || (weight === bestWeight && target && other.size > target.size)) {
        bestWeight = weight;
        target = other;
      }
    }
    if (!target) break;

    absorb(target, smallest);
    for (const id of smallest.ids) groupOf.set(id, target.id);
    for (const other of groups.values()) {
      if (other === target || other === smallest) continue;
      bump(target.id, other.id, cross.get(pairKey(smallest.id, other.id)) || 0);
    }
    groups.delete(smallest.id);
  }

  for (const group of groups.values()) refreshLabel(group, itemsById);

  // 3. 父团不再拆成 `X · #y` 小团：超过再大也保持一个团，内部按次标签生成子模块，
  //    点星团后在面板里展开，这样模块数量不会随记忆增长而爆炸。
  const finalGroups = [...groups.values()];

  // 4. 统计、评分与子模块。评分 = 规模 × 平均重要度 × 新鲜度 × 连接度。
  const finalGroupOf = new Map();
  for (const group of finalGroups) for (const id of group.ids) finalGroupOf.set(id, group.id);
  const internal = new Map();
  for (const edge of edges) {
    const a = finalGroupOf.get(edge.a);
    const b = finalGroupOf.get(edge.b);
    if (a && a === b) internal.set(a, (internal.get(a) || 0) + 1);
  }
  for (const group of finalGroups) {
    refreshLabel(group, itemsById);
    group.avgImportance = group.size ? group.sumImp / group.size : 0;
    group.avgFreshness = group.size ? group.sumFresh / group.size : 0;
    group.connectivity = 1 + Math.min(4, (internal.get(group.id) || 0) / Math.max(1, group.size));
    group.score = group.size
      * (0.35 + 0.65 * group.avgImportance)
      * (0.35 + 0.65 * group.avgFreshness)
      * group.connectivity;
    group.mainType = mainTypeOf(group.types);
    group.topTags = topTagsOf(group.tags);
    group.children = group.id === ARCHIVED_ID ? [] : childModulesOf(group, itemsById);
    const visual = group.id === ARCHIVED_ID
      ? { children: [], childOf: new Map(), radius: 0 }
      : buildVisualChildren(group, itemsById);
    group.childClusters = visual.children;
    group.childOf = visual.childOf;
    // 拆出子星云的父团需要更大的光环，才能把子星云完整包住。
    group.fillR = Math.max(fillRadiusOf(group.size), Number(visual.radius) || 0);
  }

  const sorted = finalGroups.sort((a, b) => b.score - a.score || b.size - a.size || (a.id < b.id ? -1 : 1));

  // 5. 星团中心：先算一组确定的「理想位置」，再决定当前布局怎么走。
  //    首次布局直接落到理想位置；之后每次同步沿理想位置移动一小步（settle），
  //    星团慢慢散开，不会突然跳。团变多时轨道半径也会逐步放大。
  const fillRadius = (group) => group.fillR || fillRadiusOf(group.size);
  const radiusMass = Math.sqrt(sorted.reduce((sum, group) => sum + fillRadius(group) ** 2, 0));
  const maxRadius = Math.max(0, ...sorted.map((group) => fillRadius(group)));
  const targetOrbit = clamp(
    Math.max(300 + 160 * Math.sqrt(sorted.length / 10), radiusMass * 1.5 + maxRadius, 470),
    470,
    900,
  );
  const prevRadius = Number(prev?.radius) || 0;
  const settleRatio = clamp(Number(opts.settle) || 0, 0, 1);
  const orbit = !prev || !reusePositions
    ? targetOrbit
    : settleRatio > 0
      ? prevRadius + (targetOrbit - prevRadius) * settleRatio
      : (prevRadius > 100 ? prevRadius : targetOrbit);

  // 稳定顺序：大团先分槽位。亮度评分会让排序缓慢变化，这里不用它，
  // 避免同一批星团每轮理想位置都换地方。
  const stableOrder = [...sorted].sort((a, b) => b.size - a.size || (a.id < b.id ? -1 : 1));

  // 球面候选点：黄金角螺旋 + 轻微压扁的 y 轴，保持前后和上下都有纵深。
  const CANDIDATES = 96;
  const slots = [];
  for (let i = 0; i < CANDIDATES; i += 1) {
    const gy = 1 - 2 * (i + 0.5) / CANDIDATES;
    const ring = Math.sqrt(Math.max(0, 1 - gy * gy));
    const angle = i * GOLDEN + 0.9;
    slots.push({
      x: Math.cos(angle) * ring * orbit,
      y: gy * orbit * 0.9,
      z: Math.sin(angle) * ring * orbit,
    });
  }

  const buildCenters = (base, onlyFreshMovable) => {
    const result = new Map();
    const placed = [];
    const fresh = [];
    for (const group of stableOrder) {
      // 「快忘了」固定在星图下方，「归档星云」固定在星图上方，都单独成块，方便一眼找到。
      if (group.id === FADING_ID || group.id === ARCHIVED_ID) {
        const y = group.id === FADING_ID ? -orbit * 1.08 : orbit * 1.08;
        const center = { x: 0, y, z: 0 };
        result.set(group.id, center);
        placed.push({ ...center, r: fillRadius(group) });
      }
    }
    for (const group of stableOrder) {
      if (group.id === FADING_ID || group.id === ARCHIVED_ID) continue;
      const from = base?.get(group.id);
      if (from) {
        result.set(group.id, { ...from });
        placed.push({ ...from, r: fillRadius(group) });
      } else {
        fresh.push(group);
      }
    }
    for (const group of fresh) {
      const radius = fillRadius(group);
      let best = slots[0];
      let bestClearance = -Infinity;
      for (const slot of slots) {
        let clearance = Infinity;
        for (const other of placed) {
          const gap = Math.hypot(slot.x - other.x, slot.y - other.y, slot.z - other.z) - radius - other.r;
          if (gap < clearance) clearance = gap;
        }
        if (clearance > bestClearance) {
          bestClearance = clearance;
          best = slot;
        }
      }
      const center = { x: best.x, y: best.y, z: best.z };
      result.set(group.id, center);
      placed.push({ ...center, r: radius });
    }

    // 气泡式松弛：保证团中心距离大于两个团半径之和，光环不会压在一起。
    const movable = onlyFreshMovable
      ? new Set(fresh.map((group) => group.id))
      : new Set(stableOrder.filter((group) => group.id !== FADING_ID && group.id !== ARCHIVED_ID).map((group) => group.id));
    for (let pass = 0; pass < 10; pass += 1) {
      for (let i = 0; i < stableOrder.length; i += 1) {
        for (let j = i + 1; j < stableOrder.length; j += 1) {
          const a = stableOrder[i];
          const b = stableOrder[j];
          const ca = result.get(a.id);
          const cb = result.get(b.id);
          if (!ca || !cb) continue;
          const moveA = movable.has(a.id);
          const moveB = movable.has(b.id);
          if (!moveA && !moveB) continue;
          const dx = cb.x - ca.x;
          const dy = cb.y - ca.y;
          const dz = cb.z - ca.z;
          const distance = Math.hypot(dx, dy, dz);
          const minDistance = (fillRadius(a) + fillRadius(b)) * 1.12 + 22;
          if (distance >= minDistance) continue;
          let ux = dx;
          let uy = dy;
          let uz = dz;
          if (distance < 1e-3) {
            const angle = (i + j) * GOLDEN;
            ux = Math.cos(angle);
            uy = 0.35;
            uz = Math.sin(angle);
            const len = Math.hypot(ux, uy, uz);
            ux /= len; uy /= len; uz /= len;
          } else {
            ux /= distance; uy /= distance; uz /= distance;
          }
          const push = (minDistance - Math.max(distance, 1e-3)) / (moveA && moveB ? 2 : 1);
          if (moveA) { ca.x -= ux * push; ca.y -= uy * push; ca.z -= uz * push; }
          if (moveB) { cb.x += ux * push; cb.y += uy * push; cb.z += uz * push; }
        }
      }
    }
    return result;
  };

  const currentCenters = () => {
    const base = new Map();
    for (const group of stableOrder) {
      if (group.id === FADING_ID || group.id === ARCHIVED_ID) continue;
      const old = reusePositions ? prevGroups.get(group.id) : null;
      if (!old || ![old.x, old.y, old.z].every(Number.isFinite)) continue;
      const len = Math.hypot(old.x, old.y, old.z);
      if (len <= 1e-3) continue;
      const scale = prevRadius > 100 ? orbit / prevRadius : 1;
      base.set(group.id, { x: old.x * scale, y: old.y * scale, z: old.z * scale });
    }
    return base;
  };

  let centers: Map<string, any>;
  let settleInfo = { applied: false, maxMove: 0 };
  if (!prev || !reusePositions) {
    // 首次生成或从旧版布局升级：直接落到理想位置。
    centers = buildCenters(null, false);
    settleInfo = { applied: true, maxMove: orbit };
  } else if (settleRatio > 0) {
    const base = currentCenters();
    const ideal = buildCenters(null, false);
    // 新出现的团还没有旧位置，先按「当前已占位置」找一个不压光环的空位，
    // 不能直接跳到理想槽位——那个槽位可能还被慢慢挪走的老团占着。
    const freshOnly = buildCenters(base, true);
    centers = new Map();
    // 手动「立即优化」传 settle=1，直接落到理想位置；后台同步则每次只挪一小步。
    const maxStep = settleRatio >= 1 ? Infinity : Math.max(24, orbit * 0.12);
    let maxMove = 0;
    for (const group of stableOrder) {
      const target = ideal.get(group.id);
      if (!target) continue;
      const from = base.get(group.id);
      if (!from) {
        // 手动优化时全部团一起落位，直接用理想槽位；后台微调则先避开当前占位。
        const placed = settleRatio >= 1 ? target : (freshOnly.get(group.id) || target);
        centers.set(group.id, { ...placed });
        continue;
      }
      const dx = target.x - from.x;
      const dy = target.y - from.y;
      const dz = target.z - from.z;
      const distance = Math.hypot(dx, dy, dz);
      if (distance < 0.5) { centers.set(group.id, from); continue; }
      const step = Math.min(distance, maxStep, distance * settleRatio);
      const k = step / distance;
      centers.set(group.id, { x: from.x + dx * k, y: from.y + dy * k, z: from.z + dz * k });
      if (step > maxMove) maxMove = step;
    }
    settleInfo = { applied: true, maxMove };
  } else {
    // 普通增量：老团保持原位，只有新团挑空位，保证老星不乱跑。
    centers = buildCenters(currentCenters(), true);
  }

  // 6. 星点落位：老星保留原星团内的局部偏移，新星在团内确定性地散开。
  //    有视觉子星云时，星点先落到对应子星云里，而不是继续铺满整个父团。
  const positions: Record<string, any> = {};
  const clusters: Record<string, any> = {};
  const childOf: Record<string, any> = {};
  for (const group of sorted) {
    const center = centers.get(group.id);
    if (!center) continue;
    const visualChildren: any[] = group.childClusters || [];
    const childById: Map<string, any> = new Map(visualChildren.map((child) => [child.id, child] as [string, any]));
    const oldGroup = prevGroups.get(group.id);
    const oldChildById: Map<string, any> = new Map((oldGroup?.childClusters || []).map((child) => [child.id, child] as [string, any]));
    const reused: Array<{ id: string; x: number; y: number; z: number }> = [];
    const freshByChild: Map<string, string[]> = new Map();
    for (const id of group.ids) {
      const oldGroupId = prevClusters[id];
      const oldPos = prevPositions[id];
      const oldCenter = oldGroupId ? prevGroups.get(oldGroupId) : null;
      const childId = group.childOf?.get(id) || '';
      const oldChildId = prevChildOf[id] || '';
      const reusable = oldGroupId === group.id && oldPos && oldCenter
        && [oldPos.x, oldPos.y, oldPos.z].every(Number.isFinite)
        && oldChildId === childId;
      if (reusable) {
        const child = childById.get(childId);
        const oldChild = oldChildById.get(oldChildId);
        // 子星云中心可能因为团大小变化挪了一点；星点要跟着自己的小星云走，
        // 否则会留在旧位置、跑到别的子模块里。
        const shiftX = child && oldChild ? child.x - oldChild.x : 0;
        const shiftY = child && oldChild ? child.y - oldChild.y : 0;
        const shiftZ = child && oldChild ? child.z - oldChild.z : 0;
        reused.push({
          id,
          x: oldPos.x - oldCenter.x + shiftX,
          y: oldPos.y - oldCenter.y + shiftY,
          z: oldPos.z - oldCenter.z + shiftZ,
        });
      } else {
        const list = freshByChild.get(childId) || [];
        list.push(id);
        freshByChild.set(childId, list);
      }
    }

    const base = fillRadius(group);
    const offsets = new Map(reused.map((offset) => [offset.id, offset]));
    for (const [childId, ids] of freshByChild) {
      const child = childById.get(childId);
      const origin = child || { x: 0, y: 0, z: 0 };
      const radius = child ? child.r : base;
      ids.sort((a, b) => {
        const ia = itemsById.get(a) || {};
        const ib = itemsById.get(b) || {};
        return (Number(ib.importance) || 0) - (Number(ia.importance) || 0) || (a < b ? -1 : 1);
      });
      ids.forEach((id, index) => {
        const count = ids.length;
        const t = count <= 1 ? 0.5 : (index + 0.5) / count;
        const rr = radius * Math.cbrt(t);
        const polar = Math.acos(clamp(1 - 2 * t, -1, 1));
        let angle = index * GOLDEN + 0.9 + ((group.id.length + childId.length) % 7) * 0.35;
        let offset: { id: string; x: number; y: number; z: number } = {
          id,
          x: origin.x + rr * Math.sin(polar) * Math.cos(angle),
          y: origin.y + rr * Math.cos(polar),
          z: origin.z + rr * Math.sin(polar) * Math.sin(angle),
        };
        for (let attempt = 0; attempt < 6; attempt += 1) {
          const hit = reused.some((other) => Math.hypot(offset.x - other.x, offset.y - other.y, offset.z - other.z) < 3.5);
          if (!hit) break;
          angle += GOLDEN;
          offset = {
            id,
            x: origin.x + rr * Math.sin(polar) * Math.cos(angle),
            y: origin.y + rr * Math.cos(polar),
            z: origin.z + rr * Math.sin(polar) * Math.sin(angle),
          };
        }
        offsets.set(id, offset);
      });
    }

    let reach = base;
    for (const offset of offsets.values()) reach = Math.max(reach, Math.hypot(offset.x, offset.y, offset.z));
    group.r = round3(Math.max(base, reach * 1.04));
    for (const [id, offset] of offsets) {
      positions[id] = {
        x: Math.round(center.x + offset.x) || 0,
        y: Math.round(center.y + offset.y) || 0,
        z: Math.round(center.z + offset.z) || 0,
      };
      clusters[id] = group.id;
      if (group.childOf?.has(id)) childOf[id] = group.childOf.get(id);
    }
  }

  return {
    version: LAYOUT_VERSION,
    radius: round3(orbit),
    groups: sorted.map((group) => ({
      id: group.id,
      label: group.label,
      x: round3(centers.get(group.id)?.x || 0),
      y: round3(centers.get(group.id)?.y || 0),
      z: round3(centers.get(group.id)?.z || 0),
      r: group.r || 0,
      total: group.size,
      mainType: group.mainType,
      tags: group.topTags,
      children: group.children || [],
      // 父团内部的视觉子星云，坐标相对父团中心；只用于渲染和点入，不改变归属。
      childClusters: (group.childClusters || []).map((child) => ({
        id: child.id,
        label: child.label,
        total: child.total,
        x: round3(child.x),
        y: round3(child.y),
        z: round3(child.z),
        r: round3(child.r),
      })),
    })),
    clusters,
    positions,
    childOf,
    // 给模块层记录本轮位置调整量，便于日志观察自动优化有没有在动。
    settle: { applied: settleInfo.applied, maxMove: round3(settleInfo.maxMove) },
  };
}
