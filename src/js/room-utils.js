/**
 * room-utils.js
 * 冒险房间界面使用的纯逻辑：网格距离、资源/奖励规范化、错误文案与时间格式。
 * 不依赖 Vue 或 DOM，方便单元测试。
 */

export const ATTRIBUTE_OPTIONS = [
  { id: 'strength', name: '力量' },
  { id: 'dexterity', name: '敏捷' },
  { id: 'stamina', name: '耐力' },
  { id: 'intelligence', name: '智力' },
  { id: 'perception', name: '感知' },
  { id: 'resolve', name: '决心' },
  { id: 'composure', name: '风度' },
  { id: 'manipulation', name: '操控' },
  { id: 'presence', name: '沉着' },
];

export const REST_CHOICES = {
  short: [
    { value: 'heal-b', label: '全部 B（轻伤）恢复为完好' },
    { value: 'heal-2l', label: '最多 2L（重伤）恢复为完好' },
    { value: 'heal-1a', label: '1A（恶性伤害）恢复为完好' },
  ],
  long: [
    { value: 'heal-l-all', label: '全部 L 恢复为完好' },
    { value: 'a-to-l', label: '全部 A 转为 L' },
    { value: 'recover-willpower', label: '恢复意志力（1D2 + 传奇决心 + 传奇沉着）' },
    { value: 'recover-attribute-damage', label: '恢复 1 点属性伤害' },
  ],
};

export const OP_OPTIONS = [
  { value: 'addBuff', label: 'addBuff · 添加/叠加状态' },
  { value: 'removeBuff', label: 'removeBuff · 移除状态' },
  { value: 'restoreHealth', label: 'restoreHealth · 恢复生命槽' },
  { value: 'grantTempHealth', label: 'grantTempHealth · 授予临时生命' },
  { value: 'dealDamage', label: 'dealDamage · 固定伤害' },
];

export const RESOURCE_TYPE_LABELS = {
  bloodline: '血统',
  modification: '改造',
  cultivation: '修炼',
  school: '流派',
  title: '称号',
  skill: '技能',
  item: '物品',
  buff: '状态 Buff',
};

export const RESOURCE_CATEGORY_BUTTONS = [
  { value: 'all', label: '全部' },
  { value: 'bloodline', label: '血统' },
  { value: 'modification', label: '改造' },
  { value: 'cultivation', label: '修炼' },
  { value: 'school', label: '流派' },
  { value: 'title', label: '称号' },
  { value: 'skill', label: '技能' },
  { value: 'item', label: '物品' },
  { value: 'buff', label: '状态 Buff' },
];

export const BUFF_PERSISTENCE_LABELS = {
  encounter: '遭遇级临时',
  semi_permanent: '半永久（战后持久化）',
  permanent: '永久',
};

export function formatResourcePrice(resource) {
  if (!resource || typeof resource !== 'object') return '';
  if (resource.price != null && String(resource.price).trim()) {
    return String(resource.price).trim();
  }
  const prices = (Array.isArray(resource.levels) ? resource.levels : [])
    .map((lvl) => (lvl && lvl.price != null ? String(lvl.price).trim() : ''))
    .filter(Boolean);
  if (!prices.length) return '';
  const unique = [...new Set(prices)];
  if (unique.length === 1) return unique[0];
  return `${unique[0]} ~ ${unique[unique.length - 1]}`;
}

export function formatResourceRank(resource) {
  if (!resource || typeof resource !== 'object') return '';
  if (resource.rank != null && String(resource.rank).trim()) {
    return String(resource.rank).trim();
  }
  const ranks = (Array.isArray(resource.levels) ? resource.levels : [])
    .map((lvl) => (lvl && lvl.rank != null ? String(lvl.rank).trim() : ''))
    .filter(Boolean);
  if (!ranks.length) return '';
  const unique = [...new Set(ranks)];
  if (unique.length === 1) return unique[0];
  return `${unique[0]} ~ ${unique[unique.length - 1]}`;
}

export const ITEM_KIND_LABELS = {
  equipment: '装备',
  consumable: '消耗品',
};

export const OUTCOME_LABELS = {
  victory: '胜利',
  defeat: '失败',
  retreat: '撤退',
  other: '其他',
};

export const TEAM_LABELS = {
  party: '友方',
  enemy: '敌方',
  neutral: '中立',
};

export const TURN_ACTION_LABELS = {
  standard: '标准',
  move: '移动',
  swift: '迅捷',
  reaction: '反应',
};

export const ACTION_COST_LABELS = {
  standard: '标准动作',
  move: '移动动作',
  swift: '迅捷动作',
  reaction: '反应动作',
  free: '自由动作',
  fullRound: '整轮动作',
};

export const TARGET_SCOPE_LABELS = {
  any: '任意他者',
  enemy: '仅敌方',
  ally: '仅友方',
  self: '仅自身',
};

/** 规则书（进阶战斗规则）动作清单：用于战斗动作栏分组展示与后续后端接入扩展。 */
export const RULEBOOK_COMBAT_ACTIONS = [
  {
    id: 'full-block',
    name: '全力格挡',
    cost: 'standard',
    costLabel: '标准动作',
    summary: '直到下次使用标准或移动动作前，基础防御变为两倍。',
  },
  {
    id: 'reload',
    name: '更换弹匣',
    cost: 'move',
    costLabel: '移动动作',
    summary: '拆卸旧弹匣并装填触手可及的弹药，填满枪械弹仓。',
  },
  {
    id: 'stand-up',
    name: '起身',
    cost: 'move',
    costLabel: '移动动作',
    summary: '从倒地 / 卧倒状态站起，解除倒地带来的防御与移动影响。',
  },
  {
    id: 'focused-move',
    name: '专注移动',
    cost: 'swift',
    costLabel: '迅捷动作',
    summary: '进行敏捷 + 运动检定，本回合移动力增加等同于检定成功数。',
  },
  {
    id: 'aim',
    name: '瞄准',
    cost: 'fullRound',
    costLabel: '整轮动作',
    summary: '远程武器瞄准检定，下一次攻击获得等同成功数的额外伤害（计入上限）。',
  },
  {
    id: 'charge',
    name: '冲锋',
    cost: 'fullRound',
    costLabel: '整轮动作',
    summary: '向 1.5 倍移动距离内无阻挡直线的敌方冲锋，按距离增攻减防。',
  },
  {
    id: 'execute',
    name: '处决',
    cost: 'fullRound',
    costLabel: '整轮动作',
    summary: '对无助状态目标直接造成伤害上限伤害，附近敌方可用反应打断。',
  },
  {
    id: 'prone',
    name: '卧倒',
    cost: 'fullRound',
    costLabel: '整轮动作',
    summary: '主动倒地：对远程/范围 +3 无名护甲，对近战防御 -6 减值。',
  },
  {
    id: 'first-aid',
    name: '急救',
    cost: 'fullRound',
    costLabel: '整轮动作',
    summary: '对触及范围内昏厥队友进行医学检定，成功后 1A 转完好并解除昏厥。',
  },
  {
    id: 'opportunity-attack',
    name: '借机攻击',
    cost: 'reaction',
    costLabel: '反应动作',
    summary: '敌方以移动动作离开攻击范围时，回合外立即进行一次无主动加成的攻击。',
  },
];

export const OWNER_ONLY_ROOM_TABS = ['maps', 'monsters', 'rewards'];

export function canAccessRoomTab(tabId, isOwner) {
  return !!isOwner || !OWNER_ONLY_ROOM_TABS.includes(tabId);
}

export function resolveRoomTab(tabId, isOwner) {
  return canAccessRoomTab(tabId, isOwner) ? tabId : 'overview';
}

export function visibleRoomTabs(snapshot, isOwner) {
  const c = snapshot || {};
  const maps = Array.isArray(c.maps) ? c.maps : [];
  const monsters = Array.isArray(c.monsters) ? c.monsters : [];
  const actors = Array.isArray(c.actors) ? c.actors : [];
  const rests = Array.isArray(c.rests) ? c.rests : [];
  const rewards = Array.isArray(c.rewards) ? c.rewards : [];
  const tabs = [
    { id: 'overview', label: '探索总览' },
    { id: 'battle', label: '战斗', badge: c.activeEncounter ? '进行中' : (isOwner && c.setupEncounter ? '初始化中' : '') },
    { id: 'maps', label: '地图', badge: maps.length },
    { id: 'monsters', label: '怪物预设', badge: monsters.length },
    { id: 'actors', label: '角色动态', badge: actors.length },
    { id: 'rest', label: '时间与休息', badge: rests.length },
    {
      id: 'rewards',
      label: '奖励',
      badge: rewards.filter((reward) => reward && reward.status === 'pending').length,
    },
    { id: 'console', label: '控制台' },
    { id: 'settings', label: '房间设置' },
  ];
  return tabs.filter((tab) => canAccessRoomTab(tab.id, isOwner));
}

export function isPlayerCharacterActor(actor) {
  return !!(actor && actor.kind === 'character' && actor.isNpc === false);
}

export function findControlledPlayerActor(actors, userId) {
  if (userId === null || userId === undefined) return null;
  return (Array.isArray(actors) ? actors : []).find((actor) => (
    isPlayerCharacterActor(actor) && actor.controllerUserId === userId
  )) || null;
}

export function canSyncPlayerActor(actor, userId, allowCharacterSync) {
  return !!(
    allowCharacterSync === true
    && userId !== null && userId !== undefined
    && isPlayerCharacterActor(actor)
    && actor.characterId
    && actor.controllerUserId === userId
  );
}

export function toInteger(value, fallback = 0) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  const text = String(value == null ? '' : value).trim();
  if (!text) return fallback;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
}

export function clampCell(value, size) {
  const max = Math.max(0, toInteger(size, 1) - 1);
  return Math.max(0, Math.min(max, toInteger(value, 0)));
}

/** Chebyshev 距离：斜向相邻也算 1 格；带 z 与 gridScale 时同时纳入高度差。 */
export function chebyshevDistance(a, b, gridScale = 1) {
  if (!a || !b) return null;
  const horizontal = Math.max(Math.abs(toInteger(a.x) - toInteger(b.x)), Math.abs(toInteger(a.y) - toInteger(b.y)));
  const za = Number.isInteger(a.z) ? a.z : 0;
  const zb = Number.isInteger(b.z) ? b.z : 0;
  const scale = gridScale === 2 ? 2 : 1;
  return Math.max(horizontal, Math.abs(za - zb) * scale);
}

export function defaultFootprintForScale(gridScale = 1) {
  const s = gridScale === 2 ? 2 : 1;
  const out = [];
  for (let dy = 0; dy < s; dy += 1) {
    for (let dx = 0; dx < s; dx += 1) out.push({ dx, dy });
  }
  return out;
}

export function normalizeFootprintCells(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const seen = new Set();
  const list = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const dx = toInteger(item.dx, 0);
    const dy = toInteger(item.dy, 0);
    const key = `${dx},${dy}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ dx, dy });
  }
  if (!list.length) return [];
  const minDx = Math.min(...list.map((c) => c.dx));
  const minDy = Math.min(...list.map((c) => c.dy));
  return list
    .map((c) => ({ dx: c.dx - minDx, dy: c.dy - minDy }))
    .sort((a, b) => (a.dy - b.dy) || (a.dx - b.dx));
}

export function resolveCombatantFootprint(combatant, gridScale = 1) {
  if (Array.isArray(combatant?.footprint) && combatant.footprint.length > 0) {
    return combatant.footprint;
  }
  if (Array.isArray(combatant?.customFootprint) && combatant.customFootprint.length > 0) {
    return combatant.customFootprint;
  }
  return defaultFootprintForScale(gridScale);
}

export function footprintBounds(footprint) {
  const list = Array.isArray(footprint) && footprint.length ? footprint : [{ dx: 0, dy: 0 }];
  const width = Math.max(...list.map((c) => c.dx)) + 1;
  const height = Math.max(...list.map((c) => c.dy)) + 1;
  return { width, height, count: list.length };
}

export function occupiedCellsFor(combatant, gridScale = 1, overrideAnchor = null) {
  const anchor = overrideAnchor || combatant;
  if (!anchor || anchor.x == null || anchor.y == null) return [];
  const fp = resolveCombatantFootprint(combatant, gridScale);
  return fp.map((c) => ({ x: toInteger(anchor.x) + c.dx, y: toInteger(anchor.y) + c.dy }));
}

export function isFootprintInsideMap(anchor, footprint, map) {
  if (!anchor || !map) return false;
  const list = Array.isArray(footprint) && footprint.length ? footprint : [{ dx: 0, dy: 0 }];
  return list.every((c) => {
    const x = toInteger(anchor.x) + c.dx;
    const y = toInteger(anchor.y) + c.dy;
    return x >= 0 && y >= 0 && x < map.widthCells && y < map.heightCells;
  });
}

export function footprintDistanceToCell(combatant, cell, gridScale = 1) {
  const cells = occupiedCellsFor(combatant, gridScale);
  if (!cells.length || !cell) return null;
  let best = Number.POSITIVE_INFINITY;
  for (const c of cells) {
    const d = Math.max(Math.abs(c.x - toInteger(cell.x)), Math.abs(c.y - toInteger(cell.y)));
    if (d < best) best = d;
  }
  return Number.isFinite(best) ? best : null;
}

export function combatantDistance(a, b, gridScale = 1) {
  if (!a || !b || a.x == null || a.y == null || b.x == null || b.y == null) return null;
  const scale = gridScale === 2 ? 2 : 1;
  const cellsA = occupiedCellsFor(a, scale);
  const cellsB = occupiedCellsFor(b, scale);
  let horizontalSubCells = Number.POSITIVE_INFINITY;
  for (const ca of cellsA) {
    for (const cb of cellsB) {
      const d = Math.max(Math.abs(ca.x - cb.x), Math.abs(ca.y - cb.y));
      if (d < horizontalSubCells) horizontalSubCells = d;
    }
  }
  if (!Number.isFinite(horizontalSubCells)) return null;
  const verticalMeters = Math.abs((Number.isInteger(a.z) ? a.z : 0) - (Number.isInteger(b.z) ? b.z : 0));
  const subCells = Math.max(horizontalSubCells, verticalMeters * scale);
  return {
    horizontalSubCells,
    verticalMeters,
    subCells,
    meters: subCells / scale,
    gridScale: scale,
  };
}

export function formatDistanceLabel(meters, gridScale = 1) {
  if (meters === null || meters === undefined || Number.isNaN(Number(meters))) return '—';
  const m = Number(meters);
  const text = Number.isInteger(m) ? String(m) : m.toFixed(1).replace(/\.0$/, '');
  return gridScale === 2 ? `${text} 米` : `${text} 格`;
}

export function footprintSummary(footprint) {
  if (!Array.isArray(footprint) || footprint.length === 0) return '默认（同标准角色）';
  const b = footprintBounds(footprint);
  const isRect = b.width * b.height === b.count;
  return isRect ? `${b.width}×${b.height}（${b.count} 格）` : `不规则 ${b.width}×${b.height}（${b.count} 格）`;
}

function rectCells(w, h) {
  const out = [];
  for (let dy = 0; dy < h; dy += 1) {
    for (let dx = 0; dx < w; dx += 1) out.push({ dx, dy });
  }
  return out;
}

export const FOOTPRINT_PRESETS = [
  { id: 'default', label: '默认（同角色）', cells: [] },
  { id: '1x1', label: '1×1 极小', cells: rectCells(1, 1) },
  { id: '2x2', label: '2×2 标准(1角色)', cells: rectCells(2, 2) },
  { id: '4x4', label: '4×4 大型(2×2角色)', cells: rectCells(4, 4) },
  { id: '6x6', label: '6×6 巨型(3×3角色)', cells: rectCells(6, 6) },
  { id: '4x2', label: '4×2 长条形', cells: rectCells(4, 2) },
  {
    id: 'l-shape',
    label: 'L 形（不规则）',
    cells: [
      { dx: 0, dy: 0 }, { dx: 1, dy: 0 },
      { dx: 0, dy: 1 }, { dx: 1, dy: 1 },
      { dx: 0, dy: 2 }, { dx: 1, dy: 2 }, { dx: 2, dy: 2 }, { dx: 3, dy: 2 },
      { dx: 0, dy: 3 }, { dx: 1, dy: 3 }, { dx: 2, dy: 3 }, { dx: 3, dy: 3 },
    ],
  },
  {
    id: 't-shape',
    label: 'T 形（不规则）',
    cells: [
      { dx: 0, dy: 0 }, { dx: 1, dy: 0 }, { dx: 2, dy: 0 }, { dx: 3, dy: 0 },
      { dx: 1, dy: 1 }, { dx: 2, dy: 1 },
      { dx: 1, dy: 2 }, { dx: 2, dy: 2 },
    ],
  },
  {
    id: 'cross',
    label: '十字形（不规则）',
    cells: [
      { dx: 1, dy: 0 },
      { dx: 0, dy: 1 }, { dx: 1, dy: 1 }, { dx: 2, dy: 1 },
      { dx: 1, dy: 2 },
    ],
  },
];

export function elevationFillColor(value) {
  const n = toInteger(value, 0);
  if (n === 0) return 'transparent';
  if (n > 0) {
    const alpha = Math.min(0.48, 0.14 + n * 0.08);
    return `rgba(250, 176, 5, ${alpha.toFixed(2)})`;
  }
  const alpha = Math.min(0.48, 0.14 + Math.abs(n) * 0.08);
  return `rgba(59, 130, 246, ${alpha.toFixed(2)})`;
}

/** 参战单位是否已经放置到战斗地图（x/y 均可为 0，需与 null 区分）。 */
export function isCombatantPlaced(combatant) {
  return !!combatant && Number.isInteger(combatant.x) && Number.isInteger(combatant.y);
}

/** 至少一个参战单位且全部已放置时才能由房主开始战斗。 */
export function allCombatantsPlaced(combatants) {
  const list = Array.isArray(combatants) ? combatants : [];
  return list.length > 0 && list.every(isCombatantPlaced);
}

/**
 * 当前行动者是否可由该用户操作：只有当前行动者的控制者本人或房主可以。
 */
export function canActAsCurrent(currentCombatant, userId, isOwner) {
  if (!currentCombatant) return false;
  if (isOwner === true) return true;
  return userId !== null && userId !== undefined && currentCombatant.controllerUserId === userId;
}

/** 判断目标单位是否符合当前攻击方式的 targetScope（any / enemy / ally / self）。 */
export function isAttackTargetAllowed(attackerCombatant, targetCombatant, rawScope = 'any') {
  if (!attackerCombatant || !targetCombatant) return false;
  const scope = Object.prototype.hasOwnProperty.call(TARGET_SCOPE_LABELS, rawScope) ? rawScope : 'any';
  const sameActor = attackerCombatant.actorId === targetCombatant.actorId;
  if (scope === 'self') return sameActor;
  if (sameActor) return false;
  if (scope === 'enemy') return attackerCombatant.team !== targetCombatant.team;
  if (scope === 'ally') return attackerCombatant.team === targetCombatant.team;
  return true;
}

/** 根据后端返回的 availableActions 判断指定动作消耗是否可执行（free 始终可用）。 */
export function isActionCostAvailable(availableActions, cost = 'standard') {
  if (cost === 'free') return true;
  const avail = availableActions || {};
  if (cost === 'fullRound') {
    return Boolean(avail.standard && avail.move && avail.swift);
  }
  return Boolean(avail[cost]);
}

/** 原始动作已用完但可按「标准→移动→迅捷」向下转化时，给按钮的提示文案。 */
export function actionConversionHint(actions, kind) {
  if (kind === 'free') return '';
  const a = actions || {};
  const left = toInteger(a[kind], 0);
  if (left > 0) return '';
  if (kind === 'move') return toInteger(a.standard, 0) > 0 ? '将转化标准动作' : '';
  if (kind === 'swift') {
    if (toInteger(a.move, 0) > 0) return '将转化移动动作';
    if (toInteger(a.standard, 0) > 0) return '将转化标准动作';
    return '';
  }
  return '';
}

export function diceRollModeLabel(mode) {
  return mode === 'ww' ? '骰池 .ww' : '常规求和';
}

/** 掷骰结果统一为 { id, result }：标题只读 result.label / result.mode。 */
export function diceRollTitle(result) {
  const r = result || {};
  const label = String(r.label || '').trim();
  return label || diceRollModeLabel(r.mode);
}

/** 掷骰输入摘要：常规求和展示 nDs±M；骰池展示骰数与加骰阈值。 */
export function diceRollInputSummary(result) {
  const r = result || {};
  if (r.mode === 'ww') {
    return `${toInteger(r.count, 0)} 颗 d10 · 加骰阈值 ≥ ${toInteger(r.explodeOn, 10)}`;
  }
  const modifier = toInteger(r.modifier, 0);
  const modifierText = modifier === 0 ? '' : (modifier > 0 ? ` + ${modifier}` : ` − ${Math.abs(modifier)}`);
  return `${toInteger(r.count, 0)}d${toInteger(r.sides, 0)}${modifierText}`;
}

export function emptyReward() {
  return { dStory: 0, score: 0, xp: 0, items: [] };
}

export function cloneReward(reward) {
  const source = reward && typeof reward === 'object' ? reward : {};
  return {
    dStory: Math.max(0, toInteger(source.dStory, 0)),
    cStory: Math.max(0, toInteger(source.cStory, 0)),
    bStory: Math.max(0, toInteger(source.bStory, 0)),
    aStory: Math.max(0, toInteger(source.aStory, 0)),
    sStory: Math.max(0, toInteger(source.sStory, 0)),
    score: Math.max(0, toInteger(source.score, 0)),
    xp: Math.max(0, toInteger(source.xp, 0)),
    items: (Array.isArray(source.items) ? source.items : []).map((item) => ({
      itemId: String(item && item.itemId ? item.itemId : ''),
      qty: Math.max(0, toInteger(item && item.qty, 1)),
    })),
  };
}

/** 与后端 parseReward 对齐：合并重复 itemId，再按 itemId 排序。 */
export function normalizeRewardForCompare(reward) {
  const source = cloneReward(reward);
  const itemMap = new Map();
  for (const item of source.items) {
    if (!item.itemId || item.qty <= 0) continue;
    itemMap.set(item.itemId, (itemMap.get(item.itemId) || 0) + item.qty);
  }
  return {
    dStory: source.dStory,
    cStory: source.cStory,
    bStory: source.bStory,
    aStory: source.aStory,
    sStory: source.sStory,
    score: source.score,
    xp: source.xp,
    items: [...itemMap.entries()]
      .map(([itemId, qty]) => ({ itemId, qty }))
      .sort((a, b) => a.itemId.localeCompare(b.itemId)),
  };
}

/** 把所有分配累加为一份奖励（奖励必须恰好等于暂存奖励）。 */
export function sumRewardAllocations(allocations) {
  const totals = { dStory: 0, cStory: 0, bStory: 0, aStory: 0, sStory: 0, score: 0, xp: 0, items: [] };
  for (const allocation of Array.isArray(allocations) ? allocations : []) {
    const reward = cloneReward(allocation);
    totals.dStory += reward.dStory;
    totals.cStory += reward.cStory;
    totals.bStory += reward.bStory;
    totals.aStory += reward.aStory;
    totals.sStory += reward.sStory;
    totals.score += reward.score;
    totals.xp += reward.xp;
    totals.items.push(...reward.items);
  }
  return normalizeRewardForCompare(totals);
}

export function rewardMatchesStaged(allocations, staged) {
  const totals = sumRewardAllocations(allocations);
  const expected = normalizeRewardForCompare(staged);
  for (const key of ['dStory', 'cStory', 'bStory', 'aStory', 'sStory', 'score', 'xp']) {
    if (totals[key] !== expected[key]) return false;
  }
  if (totals.items.length !== expected.items.length) return false;
  return totals.items.every((item, index) => (
    item.itemId === expected.items[index].itemId && item.qty === expected.items[index].qty
  ));
}

export function rewardSummaryText(reward) {
  const normalized = cloneReward(reward);
  const itemText = normalized.items
    .filter((item) => item.itemId && item.qty > 0)
    .map((item) => `${item.itemId}×${item.qty}`)
    .join('、');
  const extraTiers = [
    normalized.cStory ? `C支线 ${normalized.cStory}` : '',
    normalized.bStory ? `B支线 ${normalized.bStory}` : '',
    normalized.aStory ? `A支线 ${normalized.aStory}` : '',
    normalized.sStory ? `S支线 ${normalized.sStory}` : '',
  ].filter(Boolean).join(' · ');
  return `剧情点 ${normalized.dStory}${extraTiers ? ` · ${extraTiers}` : ''} · 积分 ${normalized.score} · XP ${normalized.xp}${itemText ? ` · 物品：${itemText}` : ''}`;
}

export function healthSummary(health) {
  const h = health || {};
  return `完好 ${toInteger(h.intact)} / B ${toInteger(h.b)} / L ${toInteger(h.l)} / A ${toInteger(h.a)} / 临时 ${toInteger(h.temp)}`;
}

export function roomClockLabel(minutes) {
  const total = Math.max(0, toInteger(minutes, 0));
  const day = Math.floor(total / 1440) + 1;
  const rest = total % 1440;
  const hour = String(Math.floor(rest / 60)).padStart(2, '0');
  const minute = String(rest % 60).padStart(2, '0');
  return `第 ${day} 天 ${hour}:${minute}`;
}

export function formatDateText(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toLocaleString('zh-CN', { hour12: false });
}

export function attackKey(attack) {
  if (!attack) return '';
  return `${attack.kind || ''}|${attack.id || ''}`;
}

export function parseAttackKey(key) {
  const text = String(key || '');
  const index = text.indexOf('|');
  if (index < 0) return { attackKind: '', attackId: '' };
  return { attackKind: text.slice(0, index), attackId: text.slice(index + 1) };
}

export function buildMonsterPayload(form) {
  const source = form || {};
  const attacks = (Array.isArray(source.attacks) ? source.attacks : []).map((attack, index) => ({
    id: String(attack && attack.id ? attack.id : '').trim() || `attack-${index + 1}`,
    name: String(attack && attack.name ? attack.name : '').trim() || `攻击${index + 1}`,
    dp: Math.max(0, toInteger(attack && attack.dp, 0)),
    damageCap: attack && attack.damageCap !== '' && attack.damageCap != null
      ? Math.max(0, toInteger(attack.damageCap, 0)) : null,
    extraSuccess: Math.max(0, toInteger(attack && attack.extraSuccess, 0)),
    rangeCells: Math.max(1, toInteger(attack && attack.rangeCells, 1)),
    damageType: String(attack && attack.damageType ? attack.damageType : '').trim() || 'physical',
    severity: ['B', 'L', 'A'].includes(attack && attack.severity) ? attack.severity : 'L',
    actionCost: Object.prototype.hasOwnProperty.call(ACTION_COST_LABELS, attack && attack.actionCost)
      ? attack.actionCost : 'standard',
    targetScope: Object.prototype.hasOwnProperty.call(TARGET_SCOPE_LABELS, attack && attack.targetScope)
      ? attack.targetScope : 'any',
  }));
  return {
    name: String(source.name || '').trim(),
    icon: String(source.icon || ''),
    color: String(source.color || ''),
    maxHp: Math.max(1, toInteger(source.maxHp, 1)),
    armor: Math.max(0, toInteger(source.armor, 0)),
    initiativeBonus: toInteger(source.initiativeBonus, 0),
    movementCells: Math.max(1, toInteger(source.movementCells, 1)),
    footprint: normalizeFootprintCells(source.footprint),
    attacks,
    note: String(source.note || ''),
  };
}

/** 后端 409 中只有 revision 冲突会带 expected/received；其他 409 是业务冲突。 */
export function isRevisionConflict(error) {
  const details = error && error.details;
  return Number(error && error.status) === 409 && !!details
    && Number.isInteger(details.expected) && Number.isInteger(details.received);
}

const ERROR_TRANSLATIONS = [
  ['Room revision conflict', '房间版本冲突'],
  ['Revision conflict', '版本冲突'],
  ['Only the room owner can do this', '只有房主可以执行此操作'],
  ['Only the room owner can access this room resource', '只有房主可以访问此房间资源'],
  ['The room owner must delete the room instead', '房主不能退出房间，请删除房间'],
  ['Only the owner or controller', '只有房主或该对象的控制者可以执行此操作'],
  ['An actor in an active encounter cannot be deleted', '进行中的遭遇里的单位不能删除'],
  ['Character is already in this room', '该角色卡已经在本房间中'],
  ['Each player may control only one character in this room', '你在本房间已控制一张玩家角色卡，请同步已有角色卡'],
  ['Character synchronization is disabled by the room host', '房主尚未开启角色卡同步'],
  ['Only player character actors can be synchronized', '只有玩家角色卡可以使用同步功能'],
  ['Only the controlling player can synchronize this character', '只有该玩家角色卡的控制者可以同步角色卡'],
  ['Character not found', '角色卡不存在或不属于当前用户'],
  ['Room not found', '房间不存在或你尚未加入该房间'],
  ['Map not found', '地图不存在'],
  ['Monster preset not found', '怪物预设不存在'],
  ['A battle map used by an encounter cannot be resized', '已被遭遇使用的战斗地图不能修改宽高'],
  ['The active scene map cannot be deleted', '正在展示的探索场景不能删除'],
  ['A map referenced by an encounter cannot be deleted', '被遭遇引用的地图不能删除'],
  ['Scene maps do not have a grid', '探索地图没有网格宽高'],
  ['scene maps do not have a grid', '探索地图没有网格宽高'],
  ['Exploration scene must be a scene map', '探索场景必须选择 scene 类型地图'],
  ['Encounter map must be a battle map', '战斗必须使用 battle 类型地图'],
  ['outside the battle map', '坐标超出战斗地图边界'],
  ['out of range', '目标超出射程/范围'],
  ['already dead', '目标已经死亡'],
  ['A combatant cannot attack itself', '单位不能攻击自己'],
  ['This attack can only target self', '该攻击方式只能以自身为目标'],
  ['This attack can only target enemies', '该攻击方式只能以敌方为目标'],
  ['This attack can only target allies', '该攻击方式只能以友方为目标'],
  ['A room already has an active encounter', '当前已有进行中的遭遇'],
  ['Room already has an active encounter', '当前已有进行中的遭遇'],
  ['Round has not', '尚未投先攻'],
  ['Initiative has not been rolled', '尚未投先攻'],
  ['Monsters cannot be added after initiative has been rolled', '投先攻后不能再添加怪物'],
  ['Rest cannot start during', '战斗或进行中的遭遇期间不能休息'],
  ['allowance', '最近 24 小时的休息额度不足'],
  ['Only pending rewards', '只有待处理的奖励可以操作'],
  ['Allocations must add up exactly to the staged reward', '分配结果必须与暂存奖励完全一致'],
  ['Rewards can only be settled to character actors', '奖励只能结算给关联角色卡的角色动态对象'],
  ['Duplicate actor in allocations', '同一角色不能重复分配'],
  ['Only character actors in this room can rest', '只有房间内的角色动态对象可以休息'],
  ['Unknown attribute', '未知属性'],
  ['health slots intact+b+l+a must equal maxHealth', '生命槽总和必须等于最大生命值（完好 + B + L + A = 最大生命）'],
  ['Target does not have this buff', '目标没有该状态'],
  ['Room is not in an active combat encounter', '当前没有进行中的战斗遭遇'],
  ['Encounter is not active', '该遭遇当前不是正式战斗'],
  ['Encounter is not in setup', '该遭遇当前不是初始化草稿'],
  ['Encounter has ended', '遭遇已经结束'],
  ['Room already has an encounter in setup', '当前已有初始化中的遭遇'],
  ['Only character actors can be selected as character combatants', '只有角色动态对象（character）可以被选为参战角色'],
  ['Actor is already a combatant in this encounter', '该单位已经在本遭遇中'],
  ['Combatant not found', '遭遇中不存在该参战单位'],
  ['Encounter has no combatants', '遭遇还没有参战单位'],
  ['All combatants must be placed before starting combat', '还有参战单位未放置，不能开始战斗'],
  ['Only the current combatant can take actions', '只有当前行动者可以行动'],
  ['Only the current combatant controller or room owner can end this turn', '只有当前行动者的控制者或房主可以结束回合'],
  ['No standard action remaining this turn', '本回合已没有可用的标准动作'],
  ['No move action remaining this turn', '本回合已没有可用的移动动作'],
  ['No swift action remaining this turn', '本回合已没有可用的迅捷动作'],
  ['No reaction action remaining this turn', '本回合已没有可用的反应动作'],
  ['Destination exceeds movement range', '目标距离超过移动力'],
  ['Destination must differ from the current position', '移动目标不能是当前所在格'],
  ['Combatant is not placed on the battle map', '该参战单位尚未放置在战斗地图上'],
  ['Marker not found', '地图标记不存在'],
  ['mode must be brawl or weaponry', '格挡模式必须为 brawl 或 weaponry'],
  ['mode must be ww or sum', '掷骰模式必须为 ww（骰池）或 sum（常规求和）'],
  ['explodeOn must be an integer between 5 and 10', '加骰阈值需为 5–10 的整数'],
  ['count must be at most 100', '骰子数量不能超过 100'],
  ['sides must be between 2 and 1000', '骰子面数需在 2–1000 之间'],
  ['modifier must be an integer between -1000 and 1000', '调整值需为 -1000–1000 的整数'],
  ['Both actor and target must be placed on the battle map', '施放者与目标都必须已经放置在战斗地图上'],
  ['Both attacker and target must be placed on the battle map', '攻击者与目标都必须已经放置在战斗地图上'],
  ['image exceeds', '图片超过 5 MiB 上限'],
  ['imageBase64 is required', '请选择地图图片'],
];

/** 尽量将后端英文错误转为可读中文，并保留原始信息与状态码。 */
export function friendlyError(error) {
  if (!error) return '未知错误';
  if (error.code === 'NETWORK_ERROR') return error.message || '无法连接后端服务';
  const message = String(error.message || error);
  const matched = ERROR_TRANSLATIONS.find(([needle]) => message.includes(needle));
  const translated = matched ? matched[1] : message;
  const suffix = [];
  if (error.status) suffix.push(`HTTP ${error.status}`);
  if (error.code) suffix.push(error.code);
  if (matched && translated !== message) suffix.push(message);
  return suffix.length ? `${translated}（${suffix.join(' · ')}）` : translated;
}

export function describeOp(op) {
  if (!op || typeof op !== 'object') return '';
  if (op.op === 'addBonus') {
    return `${op.target || '?'} ${op.formula != null ? `公式 ${op.formula}` : `+${op.value ?? 0}`}`;
  }
  if (op.op === 'grantAttack') {
    const parts = [
      `${op.name || op.attackId || '攻击'}（${op.attackId || '?'}）`,
      op.actionCost ? ACTION_COST_LABELS[op.actionCost] || op.actionCost : '',
      op.rangeCells != null ? `射程 ${op.rangeCells} 格` : '',
      op.damageType ? op.damageType : '',
      op.severity ? op.severity : '',
      op.targetScope && op.targetScope !== 'any' ? TARGET_SCOPE_LABELS[op.targetScope] || op.targetScope : '',
      Array.isArray(op.features) && op.features.length ? `${op.features.length} 项特性` : '',
    ].filter(Boolean);
    return parts.join(' · ');
  }
  if (op.op === 'grantSpell') return `${op.name || op.spellId || '法术'}（${op.spellId || '?'}）`;
  if (op.op === 'grantEnergyPool') return op.energyPool?.name || op.energyPoolId || '能量池';
  if (op.op === 'addBuff') return `${op.name || op.buffId || '状态'} ×${op.value ?? op.stacks ?? 1}`;
  if (op.op === 'removeBuff') return `${op.buffId || '状态'}${op.value != null || op.stacks != null ? ` ×${op.value ?? op.stacks}` : '（整条）'}`;
  if (op.op === 'restoreHealth') {
    return ['b', 'l', 'a'].filter((key) => op[key]).map((key) => `${key.toUpperCase()}+${op[key]}`).join(' ') || '—';
  }
  if (op.op === 'grantTempHealth') return `临时生命 ${op.value ?? '?'}`;
  if (op.op === 'dealDamage') return `${op.amount ?? '?'} 点 ${op.severity || 'L'} 伤害`;
  return '';
}
