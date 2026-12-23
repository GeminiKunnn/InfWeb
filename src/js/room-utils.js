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
};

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

export const OWNER_ONLY_ROOM_TABS = ['maps', 'monsters', 'rewards', 'ops'];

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
    { id: 'battle', label: '战斗', badge: c.activeEncounter ? '进行中' : '' },
    { id: 'maps', label: '地图', badge: maps.length },
    { id: 'monsters', label: '怪物预设', badge: monsters.length },
    { id: 'actors', label: '角色动态', badge: actors.length },
    { id: 'rest', label: '时间与休息', badge: rests.length },
    {
      id: 'rewards',
      label: '奖励',
      badge: rewards.filter((reward) => reward && reward.status === 'pending').length,
    },
    { id: 'ops', label: '能力 OP' },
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

/** Chebyshev 距离：斜向相邻也算 1 格。 */
export function chebyshevDistance(a, b) {
  if (!a || !b) return null;
  return Math.max(Math.abs(toInteger(a.x) - toInteger(b.x)), Math.abs(toInteger(a.y) - toInteger(b.y)));
}

export function emptyReward() {
  return { dStory: 0, score: 0, xp: 0, items: [] };
}

export function cloneReward(reward) {
  const source = reward && typeof reward === 'object' ? reward : {};
  return {
    dStory: Math.max(0, toInteger(source.dStory, 0)),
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
    score: source.score,
    xp: source.xp,
    items: [...itemMap.entries()]
      .map(([itemId, qty]) => ({ itemId, qty }))
      .sort((a, b) => a.itemId.localeCompare(b.itemId)),
  };
}

/** 把所有分配累加为一份奖励（奖励必须恰好等于暂存奖励）。 */
export function sumRewardAllocations(allocations) {
  const totals = { dStory: 0, score: 0, xp: 0, items: [] };
  for (const allocation of Array.isArray(allocations) ? allocations : []) {
    const reward = cloneReward(allocation);
    totals.dStory += reward.dStory;
    totals.score += reward.score;
    totals.xp += reward.xp;
    totals.items.push(...reward.items);
  }
  return normalizeRewardForCompare(totals);
}

export function rewardMatchesStaged(allocations, staged) {
  const totals = sumRewardAllocations(allocations);
  const expected = normalizeRewardForCompare(staged);
  if (totals.dStory !== expected.dStory || totals.score !== expected.score || totals.xp !== expected.xp) {
    return false;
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
  return `剧情点 ${normalized.dStory} · 积分 ${normalized.score} · XP ${normalized.xp}${itemText ? ` · 物品：${itemText}` : ''}`;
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
  }));
  return {
    name: String(source.name || '').trim(),
    icon: String(source.icon || ''),
    color: String(source.color || ''),
    maxHp: Math.max(1, toInteger(source.maxHp, 1)),
    armor: Math.max(0, toInteger(source.armor, 0)),
    initiativeBonus: toInteger(source.initiativeBonus, 0),
    movementCells: Math.max(1, toInteger(source.movementCells, 1)),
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
  if (op.op === 'grantAttack') return `${op.name || op.attackId || '攻击'}（${op.attackId || '?'}）`;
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
