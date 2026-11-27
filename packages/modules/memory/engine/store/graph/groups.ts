import { ARCHIVED_ID, ARCHIVED_LABEL, EVENT_ROOT_ID, EVENT_ROOT_LABEL, EVENT_ROOT_TAG, EXPERIENCE_PREFIX, FADING_ID, FADING_LABEL, FADING_THRESHOLD, GOLDEN, LAYOUT_VERSION, TYPE_ORDER, clamp, round3, timeOf } from './shared.ts'
import { brightness, grams, regionOf, similarity } from './model.ts'


const tagsOf = (item) => (Array.isArray(item?.tags) ? item.tags.map((tag) => String(tag || '').trim().slice(0, 18)).filter(Boolean) : []);

// 来源 → 顶层模块。新功能（比如以后的「任务」）只要按约定写入一级标签，
// 或者在这张表里补一行来源映射，就会自动成为一个父团，不需要改布局代码。
const SOURCE_ROOT = {
  event: { id: EVENT_ROOT_ID, label: EVENT_ROOT_LABEL },
  diary: { id: 'tag:空间日记', label: '空间日记' },
};

/** 历史布局可能把父团拆成 `父id|tag:子标签` 或 `父id|time:2024Q1`，这里折回父团。 */
const legacyParentOf = (id) => {
  const text = String(id || '');
  const cut = text.indexOf('|');
  return cut > 0 ? text.slice(0, cut) : text;
};

/** 父团 id 对应的默认标签；人物名要用记忆里的名字，等 refreshLabel 修正。 */
export const groupLabelOf = (id) => {
  if (id === FADING_ID) return FADING_LABEL;
  if (id === EVENT_ROOT_ID) return EVENT_ROOT_LABEL;
  if (id === ARCHIVED_ID) return ARCHIVED_LABEL;
  if (id === 'misc') return '杂项';
  if (id.startsWith(EXPERIENCE_PREFIX)) return '和人一起的经历';
  if (id.startsWith('tag:')) return id.slice(4, 16) || '杂项';
  if (id.startsWith('person:')) return '人物';
  return '杂项';
};

const parentTagOf = (groupId) => {
  const text = String(groupId || '');
  return text.startsWith('tag:') ? text.slice(4).split('|')[0] : '';
};

/** 星团里的小模块：跳过父标签和「经历」，取第一个剩下的标签。 */
const moduleTagOf = (item, parentTag) => tagsOf(item).slice(0, 3)
  .find((tag) => tag !== EVENT_ROOT_TAG && tag !== parentTag) || '其他';

// 批量导入的 B站 记忆时间几乎全落在同一天，按时间分段没有意义；
// 这里按标题/正文里的高频主题分成几个内容星区，让大模块在空间上真的能分开。
const CONTENT_RULES: Array<[string, RegExp]> = [
  ['美食', /米饭|奶茶|咖啡|蛋包饭|甜品|面包|电饭煲|焖饭|蛋炒饭|好吃|吃|厨|饭|锅|食谱|零食|水果|外卖/],
  ['游戏', /三角洲|LPL|CF|赛季|刀皮|枪|玩家|游戏|副本|攻略|地图|干员|皮肤|S12|赛事|战队|电竞|暗区/],
  ['萌宠', /猫|狗|鱼|白鲸|宠物|喵|汪|崽/],
];
const contentBucketOf = (item) => {
  const text = String(item?.text || '');
  for (const [label, re] of CONTENT_RULES) if (re.test(text)) return label;
  return '其他';
};

export const fillRadiusOf = (size) => (size <= 1 ? 0 : 8 + Math.cbrt(size) * 13);

/**
 * 大团内部的视觉子星云。只对真的会挤成一团的大模块拆分：
 * 主导模块超过 60 条时，按内容星区分开；其余小模块保持自己的小星云。
 * 这只是空间分组，不改变父团归属，也不影响面板原有的标签筛选。
 */
export const buildVisualChildren = (group, itemsById) => {
  const children = [];
  const childOf = new Map();
  if (group.size < 80) return { children, childOf, radius: 0 };

  const parentTag = parentTagOf(group.id);
  const modules = new Map();
  for (const id of group.ids) {
    const item = itemsById.get(id);
    if (!item) continue;
    const label = moduleTagOf(item, parentTag);
    modules.set(label, (modules.get(label) || 0) + 1);
  }
  const dominant = [...modules.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
  // 只有 B站 这种内容型大模块才继续按主题拆；人物等模块保持原来的子模块。
  const splitContent = Boolean(dominant && dominant[0] === 'B站' && dominant[1] >= 60);

  const buckets = new Map();
  for (const id of group.ids) {
    const item = itemsById.get(id);
    if (!item) continue;
    const module = moduleTagOf(item, parentTag);
    const bucket = splitContent && module === dominant[0] ? contentBucketOf(item) : '';
    const label = bucket ? `${module}·${bucket}` : module;
    const entry = buckets.get(label) || { label, ids: [] };
    entry.ids.push(id);
    buckets.set(label, entry);
  }
  if (buckets.size < 2) return { children, childOf, radius: 0 };

  const base = fillRadiusOf(group.size);
  const discRadius = base * 0.74;
  const entries = [...buckets.values()].sort((a, b) => b.ids.length - a.ids.length || (a.label < b.label ? -1 : 1));
  for (const entry of entries) {
    entry.r = Math.round(clamp(4 + Math.cbrt(entry.ids.length) * 7.2, 10, base * 0.38) * 1000) / 1000;
  }

  // 子星云铺在一个微微倾斜的盘面上（像小星系），先按黄金角螺旋落位，
  // 再做几轮气泡松弛，保证相邻子星云的边缘不叠在一起。
  const TILT = 0.42;
  entries.forEach((entry, index) => {
    const t = (index + 0.5) / entries.length;
    const angle = index * GOLDEN + 0.7;
    const orbit = discRadius * Math.sqrt(t);
    const px = Math.cos(angle) * orbit;
    const pz = Math.sin(angle) * orbit;
    const py = (index % 2 ? 1 : -1) * base * 0.08;
    entry.x = px;
    entry.y = py * Math.cos(TILT) - pz * Math.sin(TILT);
    entry.z = py * Math.sin(TILT) + pz * Math.cos(TILT);
  });
  for (let pass = 0; pass < 10; pass += 1) {
    for (let i = 0; i < entries.length; i += 1) {
      for (let j = i + 1; j < entries.length; j += 1) {
        const a = entries[i];
        const b = entries[j];
        const dx = b.x - a.x; const dy = b.y - a.y; const dz = b.z - a.z;
        const distance = Math.hypot(dx, dy, dz);
        const min = a.r + b.r + 6;
        if (distance >= min) continue;
        const ux = distance < 1e-3 ? 1 : dx / distance;
        const uy = distance < 1e-3 ? 0.3 : dy / distance;
        const uz = distance < 1e-3 ? 0 : dz / distance;
        const push = (min - Math.max(distance, 1e-3)) / 2;
        a.x -= ux * push; a.y -= uy * push; a.z -= uz * push;
        b.x += ux * push; b.y += uy * push; b.z += uz * push;
      }
    }
  }
  // 不再把子星云缩回旧半径，而是按实际占用把父团光环撑大，
  // 这样拆出来的子星云之间始终有空隙，父团也能完整包住它们。
  let reach = 0;
  for (const entry of entries) reach = Math.max(reach, Math.hypot(entry.x, entry.y, entry.z) + entry.r);
  const parentRadius = Math.max(base, reach * 1.04);
  for (const entry of entries) {
    children.push({
      id: `${group.id}|child:${entry.label}`,
      label: entry.label,
      total: entry.ids.length,
      x: entry.x, y: entry.y, z: entry.z,
      r: entry.r,
    });
    for (const id of entry.ids) childOf.set(id, children[children.length - 1].id);
  }
  return { children, childOf, radius: parentRadius };
};

/** 所有父团都按次标签汇总子模块，和面板展开、筛选用的是同一套规则。 */
export const childModulesOf = (group, itemsById) => {
  const counts = new Map();
  const parentTag = parentTagOf(group.id);
  for (const id of group.ids) {
    const item = itemsById.get(id);
    if (!item) continue;
    const label = moduleTagOf(item, parentTag);
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  const modules = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([label, count]) => ({ label, count }));
  // 全团只有一类（或全是「其他」）时不算有子结构，避免点开只看到一个多余的标签。
  return modules.length > 1 ? modules : [];
};

/** 事件记忆的归属：有 about 的是和这个人的经历，没有 about 的是自己的经历。 */
const experienceAffiliationOf = (item) => {
  const about = String(item?.about || '').trim();
  if (!about) return { id: EVENT_ROOT_ID, label: EVENT_ROOT_LABEL, fixedLabel: true };
  const name = String(item?.aboutName || about).trim().slice(0, 12) || '某人';
  return { id: `${EXPERIENCE_PREFIX}${about}`, label: `和${name}的经历`, fixedLabel: true };
};

/** 主归属：事件先按经历拆分，其余人物优先，再其次来源定义的顶层模块，最后第一个标签。 */
/** 一颗星的「主归属」：决定它落进哪个人物团 / 经历团 / 标签团。 */
interface Affiliation { id: string; label: string; fixedLabel?: boolean }

export const affiliationOf = (item): Affiliation => {
  if (item?.archivedAt || item?.invalidAt) return { id: ARCHIVED_ID, label: ARCHIVED_LABEL, fixedLabel: true };
  if (item?.source === 'event') return experienceAffiliationOf(item);
  const raw = String(item?.about || '').trim();
  const name = String(item?.aboutName || raw).trim();
  if (raw) return { id: `person:${raw}`, label: name.slice(0, 12) || '人物' };
  const root = SOURCE_ROOT[item?.source];
  if (root) return { id: root.id, label: root.label };
  const tags = tagsOf(item);
  if (tags.length) return { id: `tag:${tags[0]}`, label: tags[0].slice(0, 12) };
  return { id: 'misc', label: '杂项' };
};

/** 增量同步时算这颗星该回哪个父团：事件按经历拆分，人物跟着人走，其余折回旧父团。 */
export const canonicalHomeOf = (item, oldId) => {
  if (item?.archivedAt || item?.invalidAt) return ARCHIVED_ID;
  if (oldId === FADING_ID) return FADING_ID;
  if (item?.source === 'event') return experienceAffiliationOf(item).id;
  const about = String(item?.about || '').trim();
  if (about) {
    const parent = legacyParentOf(oldId);
    return parent.startsWith('person:') ? parent : `person:${about}`;
  }
  const root = SOURCE_ROOT[item?.source];
  if (root) return root.id;
  const parent = legacyParentOf(oldId);
  if (!parent || parent === ARCHIVED_ID) return affiliationOf(item).id;
  return parent.startsWith('person:') ? affiliationOf(item).id : parent;
};

/** 增量分组时用团里的记忆反推「和某某的经历」标签。 */
export const experienceLabelOf = (id, itemsById, ids) => {
  const about = id.slice(EXPERIENCE_PREFIX.length);
  const item = ids.map((starId) => itemsById.get(starId)).find(Boolean);
  const name = String(item?.aboutName || about).trim().slice(0, 12) || '某人';
  return `和${name}的经历`;
};

export const emptyGroup = (id, label, fixedLabel = false) => ({
  id, label, ids: [], size: 0, sumImp: 0, sumFresh: 0, types: {}, tags: {}, fixedLabel,
});

export const addToGroup = (group, item, now) => {
  group.ids.push(item.id);
  group.size += 1;
  group.sumImp += clamp(item.importance ?? 0.5, 0, 1);
  group.sumFresh += brightness(undefined, item, now);
  const region = regionOf(item);
  group.types[region] = (group.types[region] || 0) + 1;
  for (const tag of tagsOf(item).slice(0, 3)) group.tags[tag] = (group.tags[tag] || 0) + 1;
};

export const makeGroup = (id, label, ids, itemsById, now, fixedLabel = false) => {
  const group = emptyGroup(id, label, fixedLabel);
  for (const starId of ids) {
    const item = itemsById.get(starId);
    if (item) addToGroup(group, item, now);
  }
  return group;
};

export const absorb = (target, small) => {
  for (const id of small.ids) target.ids.push(id);
  target.size += small.size;
  target.sumImp += small.sumImp;
  target.sumFresh += small.sumFresh;
  for (const [key, value] of Object.entries(small.types)) target.types[key] = (target.types[key] || 0) + value;
  for (const [key, value] of Object.entries(small.tags)) target.tags[key] = (target.tags[key] || 0) + value;
};

export const mainTypeOf = (types) => TYPE_ORDER
  .map((key): [string, number] => [key, Number(types?.[key]) || 0])
  .filter(([, count]) => count > 0)
  .sort((a, b) => b[1] - a[1] || TYPE_ORDER.indexOf(a[0]) - TYPE_ORDER.indexOf(b[0]))[0]?.[0] || 'knowledge';

export const topTagsOf = (tags: Record<string, any> = {}) => Object.entries(tags || {})
  .sort((a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0) || (a[0] < b[0] ? -1 : 1))
  .slice(0, 3)
  .map(([tag]) => tag);

/** 合并后如果有大量不同主归属混在一起，就不再用某个人的名字充当整团标签。 */
export const refreshLabel = (group, itemsById) => {
  if (group.fixedLabel || group.size <= 1) return;
  const counts = new Map();
  for (const id of group.ids) {
    const item = itemsById.get(id);
    if (!item) continue;
    const label = affiliationOf(item).label;
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  let top = '';
  let topCount = 0;
  for (const [label, count] of counts) if (count > topCount || (count === topCount && label < top)) { top = label; topCount = count; }
  if (top && topCount / group.size >= 0.45) { group.label = top; return; }
  const tag = topTagsOf(group.tags)[0];
  if (tag && (group.tags[tag] || 0) / group.size >= 0.25) { group.label = tag; return; }
  group.label = mainTypeOf(group.types) === 'outdated' ? '归档' : '杂项';
};

/** 3D 星团布局：先按主归属聚团，再按评分自适应合并，最后稳定落点。 */
