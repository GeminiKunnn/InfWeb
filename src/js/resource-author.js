/**
 * resource-author.js
 * 资源编写器纯逻辑：模块化草稿模型（Level -> Feature -> Effect/Op）、
 * addBonus target 快捷拼接、已有资源载入反解析、安全 YAML + Markdown 拼装。
 */

const LEVEL_MAX_BY_TYPE = {
  bloodline: 5,
  modification: 5,
  cultivation: 9,
  school: 5,
  title: 1,
  skill: 1,
  item: 1,
  buff: 1,
  skillTree: 1,
  commonFeature: 1,
};

let uidSeq = 1;
function nextKey(prefix = 'k') {
  uidSeq += 1;
  return `${prefix}_${uidSeq}_${Math.random().toString(16).slice(2, 6)}`;
}

export function defaultLevelMaxForType(type) {
  return LEVEL_MAX_BY_TYPE[type] || 1;
}

/**
 * 规范保存文件名：<ResourceType>-<resourceId>.md（不做前缀去重，直接按规范拼接）。
 */
export function buildCanonicalFilename(type, id) {
  const safeType = cleanText(type) || 'resource';
  const safeId = cleanText(id) || '<id>';
  return `${safeType}-${safeId}.md`;
}

export const DEFAULT_TRIGGER_CATEGORIES = [
  { id: 'attack', label: '攻击流程' },
  { id: 'damage', label: '受击与伤害' },
  { id: 'action', label: '行动与恢复' },
  { id: 'lifecycle', label: '战斗周期' },
  { id: 'condition', label: '状态条件' },
];

const LIFECYCLE_TRIGGER_IDS = new Set([
  'oncombatstart',
  'oncombatend',
  'onroundstart',
  'onroundend',
  'onturnstart',
  'onturnend',
]);
const ATTACK_FLOW_TRIGGER_IDS = new Set(['onattack', 'onhit', 'ondamage']);
const DAMAGE_TRIGGER_IDS = new Set(['onbeforedamage', 'ondamaged', 'onfataldamage', 'onallydamaged']);
const CONDITION_TRIGGER_ID_SET = new Set([
  'isenergypoolempty',
  'isenergypoolfull',
  'ishealthfull',
  'ishealthbelow',
  'hasbuff',
]);

export function inferTriggerCategory(trigger) {
  if (trigger?.category) return trigger.category;
  const lower = String(trigger?.id || '').trim().toLowerCase();
  if (CONDITION_TRIGGER_ID_SET.has(lower)) return 'condition';
  if (LIFECYCLE_TRIGGER_IDS.has(lower)) return 'lifecycle';
  if (ATTACK_FLOW_TRIGGER_IDS.has(lower)) return 'attack';
  if (DAMAGE_TRIGGER_IDS.has(lower)) return 'damage';
  return 'action';
}

export function normalizeTriggerList(schema) {
  if (Array.isArray(schema?.triggerList) && schema.triggerList.length) {
    return schema.triggerList.map((tr) => ({
      ...tr,
      category: inferTriggerCategory(tr),
    }));
  }
  const fallbackNames = Array.isArray(schema?.triggers) ? schema.triggers : [];
  return fallbackNames.map((id) => ({
    id,
    label: id,
    description: '',
    category: inferTriggerCategory({ id }),
    scopes: [],
  }));
}

export function normalizeTriggerCategories(schema) {
  if (Array.isArray(schema?.triggerCategories) && schema.triggerCategories.length) {
    return schema.triggerCategories;
  }
  return DEFAULT_TRIGGER_CATEGORIES;
}

export function normalizeConditionTriggers(schema) {
  if (Array.isArray(schema?.conditionTriggers) && schema.conditionTriggers.length) {
    return schema.conditionTriggers.map((tr) => ({ ...tr, category: 'condition' }));
  }
  return normalizeTriggerList(schema).filter((tr) => tr.category === 'condition');
}

export function groupTriggersByCategory(triggers, categories = DEFAULT_TRIGGER_CATEGORIES) {
  const catList = Array.isArray(categories) && categories.length ? categories : DEFAULT_TRIGGER_CATEGORIES;
  const labelMap = new Map(catList.map((c) => [c.id, c.label]));
  const buckets = new Map();
  for (const c of catList) {
    buckets.set(c.id, { id: c.id, label: c.label, items: [] });
  }
  for (const tr of Array.isArray(triggers) ? triggers : []) {
    const catId = inferTriggerCategory(tr);
    if (!buckets.has(catId)) {
      buckets.set(catId, { id: catId, label: labelMap.get(catId) || catId, items: [] });
    }
    buckets.get(catId).items.push(tr);
  }
  return [...buckets.values()].filter((g) => g.items.length > 0);
}

export function createEmptyOp(opName = 'addBonus') {
  const base = {
    _key: nextKey('op'),
    op: opName,
    onTrigger: false,
    // addBonus
    target: 'attribute.strength.checkBonus.inner',
    valueMode: 'value', // 'value' | 'formula'
    value: 1,
    formula: '',
    // grantAttack / grantSpell shared
    attackId: 'custom-attack',
    spellId: 'custom-spell',
    name: '',
    attackType: 'whiteblade',
    spellType: '塑能',
    attr: 'strength',
    skill: 'weaponry',
    availableWhen: 'motion',
    rangeCells: 1,
    aoeRadius: 0,
    damageType: opName === 'grantSpell' ? 'energy' : 'physical',
    severity: 'L',
    actionCost: 'standard',
    targetScope: 'enemy',
    maxDamageMode: 'default', // 'default' | 'fixed' | 'formula' | 'null'
    maxDamageFixed: 5,
    maxDamageFormula: 'PV * 2',
    ammoDamage: 0,
    potency: 3,
    cost: 1,
    energyPoolId: 'magic',
    note: '',
    features: [],
    // grantEnergyPool
    energyPool: {
      name: '魔力',
      attr1: 'intelligence',
      attr2: '',
      recovery: '',
    },
    // runtime ops
    opTarget: 'entity.target',
    buffId: 'sampleBuff',
    buffName: '',
    stacks: 1,
    maxStacks: '',
    removeAll: true,
    b: 0,
    l: 2,
    a: 0,
    tempHealth: 3,
    amount: 2,
    // checkTrigger (调用状态条件型 Trigger)
    trigger: 'isEnergyPoolEmpty',
    negate: false,
    percent: 50,
    minStacks: 1,
  };
  if (opName === 'grantEnergyPool') {
    base.energyPoolId = 'mana';
  }
  if (opName === 'checkTrigger') {
    base.trigger = 'isEnergyPoolEmpty';
    base.energyPoolId = 'magic';
    base.opTarget = 'entity.self';
  }
  return base;
}

export function createEmptySkillTreeNode() {
  return {
    _key: nextKey('node'),
    skillId: '',
    rank: '',
    requiredLevel: 1,
    free: false,
    note: '',
  };
}

export function createEmptyFeature(index = 1, prefix = 'feature') {
  return {
    _key: nextKey('feat'),
    isRef: false,
    ref: '',
    params: {},
    id: `${prefix}-${index}`,
    name: `特性 ${index}`,
    description: '',
    hasTrigger: false,
    triggerCondition: 'onHit',
    ops: [],
  };
}

export function createEmptyCommonParam(index = 1) {
  return {
    _key: nextKey('param'),
    key: `param${index}`,
    label: `参数 ${index}`,
    kind: 'string',
    required: false,
    defaultValue: '',
    optionsText: '',
  };
}

export function createEmptyFeatureRef(commonDef = null) {
  const params = {};
  for (const p of commonDef?.params || []) {
    if (p.default !== undefined && p.default !== null && p.default !== '') {
      params[p.key] = p.default;
    } else {
      params[p.key] = '';
    }
  }
  return {
    _key: nextKey('feat'),
    isRef: true,
    ref: commonDef?.id || 'attribute-boost',
    params,
    id: '',
    name: '',
    description: '',
    hasTrigger: false,
    triggerCondition: 'onHit',
    ops: [],
  };
}

export function createEmptyLevel(levelNumber = 1) {
  return {
    _key: nextKey('lvl'),
    level: levelNumber,
    name: `第 ${levelNumber} 阶`,
    rank: '',
    price: '',
    prerequisite: '',
    skillTree: '',
    summary: '',
    features: [createEmptyFeature(1, `lv${levelNumber}-feature`)],
  };
}

export function createEmptyDraft(type = 'skill') {
  const safeType = LEVEL_MAX_BY_TYPE[type] ? type : 'skill';
  return {
    type: safeType,
    id: '',
    name: '',
    filename: '',
    levelMax: defaultLevelMaxForType(safeType),
    // item specific
    itemKind: 'equipment',
    actionCost: 'move',
    targetScope: 'self',
    rangeCells: 0,
    // buff specific
    persistence: 'encounter',
    stackable: true,
    maxStacks: '',
    note: '',
    // display metadata
    essence: '',
    rank: '',
    price: '',
    prerequisite: '',
    skillTree: '',
    summary: '',
    tagsText: '',
    // commonFeature specific
    description: '',
    hasTrigger: false,
    triggerCondition: 'onHit',
    params: safeType === 'commonFeature' ? [] : [],
    ops: safeType === 'commonFeature' ? [] : [],
    // hierarchy
    levels: (safeType === 'buff' || safeType === 'skillTree' || safeType === 'commonFeature') ? [] : [createEmptyLevel(1)],
    features: safeType === 'buff' ? [] : [],
    nodes: safeType === 'skillTree' ? [] : [],
    // markdown body
    prose: '',
  };
}

function cleanText(value) {
  return String(value == null ? '' : value).trim();
}

function toInt(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

export function buildAddBonusTarget({
  group = 'attrPool',
  attrId = 'strength',
  skillId = 'weaponry',
  derivedId = 'health',
  saveId = 'reflex',
  attackId = 'whiteblade',
  spellId = '',
  poolId = '',
  slot = 'inner',
  customTarget = '',
} = {}) {
  switch (group) {
  case 'attrPool':
    return `attribute.${attrId}.poolBonus.${slot === 'practice' ? 'practice' : 'inner'}`;
  case 'attrCheck':
    return `attribute.${attrId}.checkBonus.${slot}`;
  case 'attrBase':
    return `attribute.${attrId}.base`;
  case 'skill':
    return `skill.${skillId}.${slot}`;
  case 'derived':
    return `derivedDetail.${derivedId}.bonus.${slot}`;
  case 'save':
    return `derivedDetail.saves.${saveId}.bonus.${slot}`;
  case 'sensitive':
    return `derivedDetail.sensitive.bonus.${slot}`;
  case 'attackBonus':
    return `attack.${cleanText(attackId) || 'whiteblade'}.bonuses.${slot}`;
  case 'attackExtra':
    return `attack.${cleanText(attackId) || 'whiteblade'}.extraSuccessBonus.${slot}`;
  case 'spellBonus':
    return `spell.${cleanText(spellId) || '<spellId>'}.bonuses.${slot}`;
  case 'spellExtra':
    return `spell.${cleanText(spellId) || '<spellId>'}.extraSuccessBonus.${slot}`;
  case 'energyPool':
    return `energyPool.${cleanText(poolId) || '<poolId>'}.bonuses.${slot}`;
  case 'defenseArmor':
    return `defense.armor.${slot}`;
  case 'custom':
    return cleanText(customTarget);
  default:
    return cleanText(customTarget);
  }
}

function serializeMaxDamage(op) {
  if (op.maxDamageMode === 'null') return null;
  if (op.maxDamageMode === 'fixed') return Math.max(0, toInt(op.maxDamageFixed, 0));
  if (op.maxDamageMode === 'formula') return cleanText(op.maxDamageFormula) || 'default';
  return 'default';
}

function buildFeatureObject(feature, { isNested = false } = {}) {
  if (feature.isRef && cleanText(feature.ref)) {
    const refObj = { ref: cleanText(feature.ref) };
    if (cleanText(feature.id)) refObj.id = cleanText(feature.id);
    if (cleanText(feature.name)) refObj.name = cleanText(feature.name);
    if (cleanText(feature.description)) refObj.description = cleanText(feature.description);
    const cleanedParams = {};
    for (const [k, v] of Object.entries(feature.params || {})) {
      if (v === '' || v === null || v === undefined) continue;
      cleanedParams[k] = v;
    }
    if (Object.keys(cleanedParams).length > 0) {
      refObj.params = cleanedParams;
    }
    return refObj;
  }

  const obj = {
    id: cleanText(feature.id),
    name: cleanText(feature.name),
  };
  if (cleanText(feature.description)) {
    obj.description = cleanText(feature.description);
  }
  if (feature.hasTrigger && cleanText(feature.triggerCondition)) {
    obj.trigger = { condition: cleanText(feature.triggerCondition) };
  }
  obj.ops = (Array.isArray(feature.ops) ? feature.ops : []).map((op) => buildOpObject(op, {
    hasParentTrigger: Boolean(obj.trigger),
    isNested,
  }));
  return obj;
}

function buildOpObject(op, { hasParentTrigger = false, isNested = false } = {}) {
  const out = { op: op.op };

  if (op.op === 'addBonus') {
    out.target = cleanText(op.target);
    if (op.valueMode === 'formula' && cleanText(op.formula)) {
      out.formula = cleanText(op.formula);
    } else if (typeof op.value === 'string' && op.value.includes('{{')) {
      out.value = cleanText(op.value);
    } else {
      out.value = toInt(op.value, 0);
    }
  } else if (op.op === 'grantAttack') {
    out.attackId = cleanText(op.attackId);
    out.name = cleanText(op.name);
    out.attackType = op.attackType || 'whiteblade';
    out.attr = op.attr || 'strength';
    out.skill = op.skill || 'weaponry';
    out.availableWhen = cleanText(op.availableWhen) || 'motion';
    out.rangeCells = Math.max(1, toInt(op.rangeCells, 1));
    if (toInt(op.aoeRadius, 0) >= 1) out.aoeRadius = toInt(op.aoeRadius, 1);
    out.damageType = cleanText(op.damageType) || 'physical';
    out.severity = op.severity || 'L';
    out.actionCost = op.actionCost || 'standard';
    out.targetScope = op.targetScope || 'any';
    out.maxDamage = serializeMaxDamage(op);
    if (['semi', 'full', 'bow'].includes(out.attackType) && toInt(op.ammoDamage, 0) > 0) {
      out.ammoDamage = Math.max(0, toInt(op.ammoDamage, 0));
    }
    if (cleanText(op.note)) out.note = cleanText(op.note);
    if (Array.isArray(op.features) && op.features.length) {
      out.features = op.features.map((f) => buildFeatureObject(f, { isNested: true }));
    }
  } else if (op.op === 'grantSpell') {
    out.spellId = cleanText(op.spellId);
    out.name = cleanText(op.name);
    out.spellType = cleanText(op.spellType) || '塑能';
    out.availableWhen = cleanText(op.availableWhen) || 'motion';
    out.potency = Math.max(0, toInt(op.potency, 0));
    out.cost = Math.max(0, toInt(op.cost, 0));
    if (cleanText(op.energyPoolId) && cleanText(op.energyPoolId) !== 'magic') {
      out.energyPoolId = cleanText(op.energyPoolId);
    }
    out.rangeCells = Math.max(1, toInt(op.rangeCells, 1));
    if (toInt(op.aoeRadius, 0) >= 1) out.aoeRadius = toInt(op.aoeRadius, 1);
    out.damageType = cleanText(op.damageType) || 'energy';
    out.severity = op.severity || 'L';
    out.actionCost = op.actionCost || 'standard';
    out.targetScope = op.targetScope || 'any';
    out.maxDamage = serializeMaxDamage(op);
    if (cleanText(op.note)) out.note = cleanText(op.note);
    if (Array.isArray(op.features) && op.features.length) {
      out.features = op.features.map((f) => buildFeatureObject(f, { isNested: true }));
    }
  } else if (op.op === 'grantEnergyPool') {
    out.energyPoolId = cleanText(op.energyPoolId);
    out.energyPool = {
      name: cleanText(op.energyPool && op.energyPool.name) || '能量池',
      attr1: (op.energyPool && op.energyPool.attr1) || 'intelligence',
      attr2: (op.energyPool && op.energyPool.attr2) || '',
      recovery: cleanText(op.energyPool && op.energyPool.recovery),
    };
  } else if (op.op === 'addBuff') {
    if (isNested || cleanText(op.opTarget)) out.target = cleanText(op.opTarget) || 'entity.target';
    out.buffId = cleanText(op.buffId);
    if (cleanText(op.buffName)) out.name = cleanText(op.buffName);
    out.value = Math.max(1, toInt(op.stacks, 1));
    if (op.maxStacks !== '' && op.maxStacks != null) {
      out.maxStacks = Math.max(1, toInt(op.maxStacks, 1));
    }
    if (cleanText(op.note)) out.note = cleanText(op.note);
  } else if (op.op === 'removeBuff') {
    if (isNested || cleanText(op.opTarget)) out.target = cleanText(op.opTarget) || 'entity.target';
    out.buffId = cleanText(op.buffId);
    if (!op.removeAll && op.stacks !== '' && op.stacks != null) {
      out.value = Math.max(1, toInt(op.stacks, 1));
    }
  } else if (op.op === 'restoreHealth') {
    if (isNested || cleanText(op.opTarget)) out.target = cleanText(op.opTarget) || 'entity.self';
    const b = Math.max(0, toInt(op.b, 0));
    const l = Math.max(0, toInt(op.l, 0));
    const a = Math.max(0, toInt(op.a, 0));
    if (b > 0) out.b = b;
    if (l > 0) out.l = l;
    if (a > 0) out.a = a;
  } else if (op.op === 'grantTempHealth') {
    if (isNested || cleanText(op.opTarget)) out.target = cleanText(op.opTarget) || 'entity.self';
    out.value = Math.max(1, toInt(op.tempHealth, 1));
  } else if (op.op === 'dealDamage') {
    if (isNested || cleanText(op.opTarget)) out.target = cleanText(op.opTarget) || 'entity.target';
    out.amount = Math.max(1, toInt(op.amount, 1));
    out.severity = op.severity || 'L';
  } else if (op.op === 'checkTrigger') {
    const condTrigger = cleanText(op.trigger) || 'isEnergyPoolEmpty';
    out.trigger = condTrigger;
    if (cleanText(op.opTarget)) out.target = cleanText(op.opTarget);
    if (condTrigger === 'isEnergyPoolEmpty' || condTrigger === 'isEnergyPoolFull') {
      out.energyPoolId = cleanText(op.energyPoolId) || 'magic';
    } else if (condTrigger === 'isHealthBelow') {
      out.percent = Math.max(0, Math.min(100, toInt(op.percent, 50)));
    } else if (condTrigger === 'hasBuff') {
      out.buffId = cleanText(op.buffId);
      const minStacks = Math.max(1, toInt(op.minStacks, 1));
      if (minStacks > 1) out.minStacks = minStacks;
    }
    if (op.negate) out.negate = true;
  }

  if (hasParentTrigger && op.onTrigger) {
    out.onTrigger = true;
  }
  if (cleanText(op.whenParam)) {
    out.whenParam = cleanText(op.whenParam);
  }

  return out;
}

function parseTagsText(tagsText) {
  return String(tagsText || '')
    .split(/[,，、\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

export function buildFrontMatterObject(draft) {
  const tags = parseTagsText(draft.tagsText);
  const obj = {
    id: cleanText(draft.id),
    name: cleanText(draft.name),
    type: draft.type,
  };

  if (draft.type === 'commonFeature') {
    if (cleanText(draft.summary)) obj.summary = cleanText(draft.summary);
    if (cleanText(draft.description)) obj.description = cleanText(draft.description);
    if (tags.length) obj.tags = tags;
    if (draft.hasTrigger && cleanText(draft.triggerCondition)) {
      obj.trigger = { condition: cleanText(draft.triggerCondition) };
    }
    obj.params = (Array.isArray(draft.params) ? draft.params : [])
      .filter((p) => cleanText(p.key))
      .map((p) => {
        const item = {
          key: cleanText(p.key),
          label: cleanText(p.label) || cleanText(p.key),
          kind: p.kind || 'string',
          required: Boolean(p.required),
        };
        const defText = cleanText(p.defaultValue);
        if (defText !== '') {
          item.default = item.kind === 'number' && Number.isFinite(Number(defText)) ? Number(defText) : defText;
        }
        const opts = parseTagsText(p.optionsText);
        if (opts.length) item.options = opts;
        return item;
      });
    obj.ops = (Array.isArray(draft.ops) ? draft.ops : []).map((op) => buildOpObject(op, {
      hasParentTrigger: Boolean(obj.trigger),
      isNested: false,
    }));
    return obj;
  }

  if (draft.type === 'skillTree') {
    if (cleanText(draft.summary)) obj.summary = cleanText(draft.summary);
    if (tags.length) obj.tags = tags;
    obj.nodes = (Array.isArray(draft.nodes) ? draft.nodes : [])
      .filter((n) => cleanText(n.skillId))
      .map((n) => {
        const node = { skillId: cleanText(n.skillId) };
        if (cleanText(n.rank)) node.rank = cleanText(n.rank);
        const reqLv = toInt(n.requiredLevel, 1);
        if (reqLv >= 1) node.requiredLevel = reqLv;
        if (n.free) node.free = true;
        if (cleanText(n.note)) node.note = cleanText(n.note);
        return node;
      });
    return obj;
  }

  if (draft.type === 'buff') {
    obj.persistence = draft.persistence || 'encounter';
    obj.stackable = Boolean(draft.stackable);
    obj.maxStacks = draft.maxStacks !== '' && draft.maxStacks != null
      ? Math.max(1, toInt(draft.maxStacks, 1))
      : null;
    if (cleanText(draft.note)) obj.note = cleanText(draft.note);
    if (cleanText(draft.summary)) obj.summary = cleanText(draft.summary);
    if (tags.length) obj.tags = tags;
    obj.features = (Array.isArray(draft.features) ? draft.features : [])
      .map((f) => buildFeatureObject(f, { isNested: true }));
    return obj;
  }

  obj.levelMax = Math.max(1, Math.min(defaultLevelMaxForType(draft.type), toInt(draft.levelMax, 1)));
  if (draft.type === 'item') {
    obj.itemKind = draft.itemKind || 'equipment';
    if (obj.itemKind === 'consumable') {
      if (draft.actionCost) obj.actionCost = draft.actionCost;
      if (draft.targetScope) obj.targetScope = draft.targetScope;
      if (draft.rangeCells !== '' && draft.rangeCells != null) {
        obj.rangeCells = Math.max(0, toInt(draft.rangeCells, 0));
      }
    }
  }
  if (cleanText(draft.essence)) obj.essence = cleanText(draft.essence);
  if (cleanText(draft.rank)) obj.rank = cleanText(draft.rank);
  if (cleanText(draft.price)) obj.price = cleanText(draft.price);
  if (cleanText(draft.prerequisite)) obj.prerequisite = cleanText(draft.prerequisite);
  if (cleanText(draft.skillTree)) obj.skillTree = cleanText(draft.skillTree);
  if (cleanText(draft.summary)) obj.summary = cleanText(draft.summary);
  if (tags.length) obj.tags = tags;

  obj.levels = (Array.isArray(draft.levels) ? draft.levels : []).map((lvl) => {
    const row = {
      level: Math.max(1, toInt(lvl.level, 1)),
    };
    if (cleanText(lvl.name)) row.name = cleanText(lvl.name);
    if (cleanText(lvl.rank)) row.rank = cleanText(lvl.rank);
    if (cleanText(lvl.price)) row.price = cleanText(lvl.price);
    if (cleanText(lvl.prerequisite)) row.prerequisite = cleanText(lvl.prerequisite);
    if (cleanText(lvl.summary)) row.summary = cleanText(lvl.summary);
    row.features = (Array.isArray(lvl.features) ? lvl.features : []).map((f) => buildFeatureObject(f));
    return row;
  });

  return obj;
}

// ---------------------------------------------------------------------------
// Deterministic YAML serializer (safe quoting for js-yaml / gray-matter)

const YAML_KEYWORDS = new Set(['true', 'false', 'null', '~', 'yes', 'no', 'on', 'off', 'y', 'n']);
const YAML_NEEDS_QUOTE_RE = /[:#[\]{},&*!|>'"%@`\r\n]|^\s|\s$|^[-?]\s|^$/;
const YAML_NUMBER_RE = /^[+-]?(\d+(\.\d+)?|0x[0-9a-f]+|0o[0-7]+)$/i;

function formatYamlScalar(value) {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '0';
  const s = String(value);
  if (
    YAML_NEEDS_QUOTE_RE.test(s)
    || YAML_KEYWORDS.has(s.toLowerCase())
    || YAML_NUMBER_RE.test(s)
  ) {
    return JSON.stringify(s);
  }
  return s;
}

function isScalar(value) {
  return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

export function serializeYaml(value, indent = 0) {
  const pad = ' '.repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    if (value.every(isScalar)) {
      return `[${value.map(formatYamlScalar).join(', ')}]`;
    }
    return value.map((item) => {
      if (isScalar(item)) return `${pad}- ${formatYamlScalar(item)}`;
      const entries = Object.entries(item).filter(([, v]) => v !== undefined);
      if (entries.length === 0) return `${pad}- {}`;
      const lines = entries.map(([k, v], idx) => {
        const prefix = idx === 0 ? `${pad}- ` : `${pad}  `;
        if (isScalar(v) || (Array.isArray(v) && (v.length === 0 || v.every(isScalar)))) {
          return `${prefix}${k}: ${isScalar(v) ? formatYamlScalar(v) : serializeYaml(v, indent + 4)}`;
        }
        return `${prefix}${k}:\n${serializeYaml(v, indent + 4)}`;
      });
      return lines.join('\n');
    }).join('\n');
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return '{}';
    return entries.map(([k, v]) => {
      if (isScalar(v)) return `${pad}${k}: ${formatYamlScalar(v)}`;
      if (Array.isArray(v) && (v.length === 0 || v.every(isScalar))) {
        return `${pad}${k}: ${serializeYaml(v, indent + 2)}`;
      }
      return `${pad}${k}:\n${serializeYaml(v, indent + 2)}`;
    }).join('\n');
  }
  return `${pad}${formatYamlScalar(value)}`;
}

export function compileResourceMarkdown(draft) {
  const frontMatter = serializeYaml(buildFrontMatterObject(draft), 0);
  const prose = String(draft.prose || '').trim();
  return prose
    ? `---\n${frontMatter}\n---\n\n${prose}\n`
    : `---\n${frontMatter}\n---\n`;
}

// ---------------------------------------------------------------------------
// Load an existing backend resource/buff definition back into an editable draft

function opFromDefinition(raw) {
  const op = createEmptyOp(raw.op || 'addBonus');
  op.onTrigger = Boolean(raw.onTrigger);
  if (raw.whenParam) op.whenParam = String(raw.whenParam);
  if (raw.op === 'addBonus') {
    op.target = raw.target || '';
    if (raw.formula != null) {
      op.valueMode = 'formula';
      op.formula = String(raw.formula);
    } else if (typeof raw.value === 'string' && raw.value.includes('{{')) {
      op.valueMode = 'value';
      op.value = raw.value;
    } else {
      op.valueMode = 'value';
      op.value = toInt(raw.value, 0);
    }
  } else if (raw.op === 'grantAttack' || raw.op === 'grantSpell') {
    if (raw.op === 'grantAttack') {
      op.attackId = raw.attackId || '';
      op.attackType = raw.attackType || 'whiteblade';
      op.attr = raw.attr || 'strength';
      op.skill = raw.skill || 'weaponry';
      op.ammoDamage = toInt(raw.ammoDamage, 0);
    } else {
      op.spellId = raw.spellId || '';
      op.spellType = raw.spellType || '塑能';
      op.potency = toInt(raw.potency, 0);
      op.cost = toInt(raw.cost, 0);
      op.energyPoolId = raw.energyPoolId || 'magic';
    }
    op.name = raw.name || '';
    op.availableWhen = raw.availableWhen || 'motion';
    op.rangeCells = toInt(raw.rangeCells, 1);
    op.aoeRadius = raw.aoeRadius != null ? toInt(raw.aoeRadius, 0) : 0;
    op.damageType = raw.damageType || (raw.op === 'grantSpell' ? 'energy' : 'physical');
    op.severity = raw.severity || 'L';
    op.actionCost = raw.actionCost || 'standard';
    op.targetScope = raw.targetScope || 'any';
    op.note = raw.note || '';
    if (raw.maxDamage === null) {
      op.maxDamageMode = 'null';
    } else if (typeof raw.maxDamage === 'number') {
      op.maxDamageMode = 'fixed';
      op.maxDamageFixed = raw.maxDamage;
    } else if (typeof raw.maxDamage === 'string' && raw.maxDamage !== 'default') {
      op.maxDamageMode = 'formula';
      op.maxDamageFormula = raw.maxDamage;
    } else {
      op.maxDamageMode = 'default';
    }
    op.features = (Array.isArray(raw.features) ? raw.features : []).map(featureFromDefinition);
  } else if (raw.op === 'grantEnergyPool') {
    op.energyPoolId = raw.energyPoolId || 'mana';
    op.energyPool = {
      name: raw.energyPool?.name || '能量池',
      attr1: raw.energyPool?.attr1 || 'intelligence',
      attr2: raw.energyPool?.attr2 || '',
      recovery: raw.energyPool?.recovery || '',
    };
  } else if (raw.op === 'addBuff') {
    op.opTarget = raw.target || 'entity.target';
    op.buffId = raw.buffId || '';
    op.buffName = raw.name || '';
    op.stacks = toInt(raw.stacks ?? raw.value, 1);
    op.maxStacks = raw.maxStacks ?? '';
    op.note = raw.note || '';
  } else if (raw.op === 'removeBuff') {
    op.opTarget = raw.target || 'entity.target';
    op.buffId = raw.buffId || '';
    const s = raw.stacks ?? raw.value;
    op.removeAll = s == null;
    op.stacks = s == null ? 1 : toInt(s, 1);
  } else if (raw.op === 'restoreHealth') {
    op.opTarget = raw.target || 'entity.self';
    op.b = toInt(raw.b, 0);
    op.l = toInt(raw.l, 0);
    op.a = toInt(raw.a, 0);
  } else if (raw.op === 'grantTempHealth') {
    op.opTarget = raw.target || 'entity.self';
    op.tempHealth = toInt(raw.value, 1);
  } else if (raw.op === 'dealDamage') {
    op.opTarget = raw.target || 'entity.target';
    op.amount = toInt(raw.amount, 1);
    op.severity = raw.severity || 'L';
  } else if (raw.op === 'checkTrigger') {
    op.trigger = raw.trigger || 'isEnergyPoolEmpty';
    op.opTarget = raw.target || 'entity.self';
    op.energyPoolId = raw.energyPoolId || 'magic';
    op.percent = toInt(raw.percent, 50);
    op.buffId = raw.buffId || '';
    op.minStacks = toInt(raw.minStacks, 1);
    op.negate = Boolean(raw.negate);
  }
  return op;
}

function featureFromDefinition(raw) {
  if (typeof raw?.ref === 'string' && raw.ref.trim()) {
    return {
      _key: nextKey('feat'),
      isRef: true,
      ref: raw.ref.trim(),
      params: raw.params && typeof raw.params === 'object' ? { ...raw.params } : {},
      id: '',
      name: '',
      description: '',
      hasTrigger: false,
      triggerCondition: 'onHit',
      ops: [],
    };
  }
  return {
    _key: nextKey('feat'),
    isRef: false,
    ref: '',
    params: {},
    id: raw.id || '',
    name: raw.name || '',
    description: raw.description || '',
    hasTrigger: Boolean(raw.trigger && raw.trigger.condition),
    triggerCondition: raw.trigger?.condition || 'onHit',
    ops: (Array.isArray(raw.ops) ? raw.ops : []).map(opFromDefinition),
  };
}

export function draftFromResourceDefinition(def) {
  const draft = createEmptyDraft(def.type || 'skill');
  draft.id = def.id || '';
  draft.name = def.name || '';
  draft.filename = def.id ? `${def.id}.md` : '';
  draft.essence = def.essence || '';
  draft.rank = def.rank || '';
  draft.price = def.price != null ? String(def.price) : '';
  draft.prerequisite = def.prerequisite || '';
  draft.skillTree = def.skillTree || '';
  draft.summary = def.summary || '';
  draft.tagsText = Array.isArray(def.tags) ? def.tags.join(', ') : '';
  draft.prose = def.prose || '';

  if (def.type === 'commonFeature') {
    draft.description = def.description || '';
    draft.hasTrigger = Boolean(def.trigger && def.trigger.condition);
    draft.triggerCondition = def.trigger?.condition || 'onHit';
    draft.params = (Array.isArray(def.params) ? def.params : []).map((p) => ({
      _key: nextKey('param'),
      key: p.key || '',
      label: p.label || p.key || '',
      kind: p.kind || 'string',
      required: Boolean(p.required),
      defaultValue: p.default != null ? String(p.default) : '',
      optionsText: Array.isArray(p.options) ? p.options.join(', ') : '',
    }));
    draft.ops = (Array.isArray(def.ops) ? def.ops : []).map(opFromDefinition);
    draft.levels = [];
    draft.features = [];
    draft.nodes = [];
    return draft;
  }

  if (def.type === 'skillTree') {
    draft.nodes = (Array.isArray(def.nodes) ? def.nodes : []).map((n) => ({
      _key: nextKey('node'),
      skillId: n.skillId || '',
      rank: n.rank || '',
      requiredLevel: n.requiredLevel ?? 1,
      free: Boolean(n.free),
      note: n.note || '',
    }));
    draft.levels = [];
    draft.features = [];
    return draft;
  }

  if (def.type === 'buff') {
    draft.persistence = def.persistence || 'encounter';
    draft.stackable = def.stackable !== false;
    draft.maxStacks = def.maxStacks ?? '';
    draft.note = def.note || '';
    draft.features = (Array.isArray(def.features) ? def.features : []).map(featureFromDefinition);
    draft.levels = [];
    return draft;
  }

  draft.levelMax = def.levelMax || defaultLevelMaxForType(def.type);
  if (def.type === 'item') {
    draft.itemKind = def.itemKind || 'equipment';
    if (def.actionCost) draft.actionCost = def.actionCost;
    if (def.targetScope) draft.targetScope = def.targetScope;
    if (def.rangeCells != null) draft.rangeCells = def.rangeCells;
  }
  draft.levels = (Array.isArray(def.levels) ? def.levels : []).map((lvl) => ({
    _key: nextKey('lvl'),
    level: lvl.level || 1,
    name: lvl.name || '',
    rank: lvl.rank || '',
    price: lvl.price != null ? String(lvl.price) : '',
    prerequisite: lvl.prerequisite || '',
    summary: lvl.summary || '',
    features: (Array.isArray(lvl.features) ? lvl.features : []).map(featureFromDefinition),
  }));
  return draft;
}
