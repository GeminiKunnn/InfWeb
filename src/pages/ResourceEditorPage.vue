<script setup>
// 编写资源（开发工具页）：从后端动态拉取 opList、triggerList 与枚举字典，
// 支持双下拉载入已有资源、点击「新建资源」选择大类自动载入 sample{ResourceType}.md 模板、
// 模块化构建 Level → Feature → Effect(Op) + Markdown 正文，底部确认后发送结构化数据由后端规范拼接落盘。
import { computed, onMounted, ref, watch } from 'vue';
import { api } from '../js/backend-api.js';
import { renderMarkdownHtml } from '../js/rules.js';
import { friendlyError } from '../js/room-utils.js';
import {
  buildCanonicalFilename,
  buildFrontMatterObject,
  compileResourceMarkdown,
  createEmptyCommonParam,
  createEmptyDraft,
  createEmptyFeature,
  createEmptyFeatureRef,
  createEmptyLevel,
  createEmptyOp,
  createEmptySkillTreeNode,
  defaultLevelMaxForType,
  draftFromResourceDefinition,
  groupTriggersByCategory,
  normalizeTriggerCategories,
  normalizeTriggerList,
} from '../js/resource-author.js';
import ResourceOpEditor from '../components/ResourceOpEditor.vue';

const FALLBACK_SCHEMA = {
  resourceTypes: [
    { value: 'bloodline', label: '血统', levelMax: 5 },
    { value: 'modification', label: '改造', levelMax: 5 },
    { value: 'cultivation', label: '修炼', levelMax: 9 },
    { value: 'school', label: '流派', levelMax: 5 },
    { value: 'title', label: '称号', levelMax: 1 },
    { value: 'skill', label: '技能', levelMax: 1 },
    { value: 'item', label: '物品', levelMax: 1 },
    { value: 'buff', label: '状态 Buff', levelMax: 1 },
    { value: 'skillTree', label: '技能树', levelMax: 1 },
    { value: 'commonFeature', label: '通用特性', levelMax: 1 },
  ],
  itemKinds: ['equipment', 'consumable'],
  buffPersistence: ['encounter', 'semi_permanent', 'permanent'],
  essences: ['科幻', '魔幻', '特异', '通用'],
  ranks: ['无级别', '无支线', 'D', 'C', 'B', 'A', 'S'],
  damageTypes: ['physical', 'energy', 'fire', 'cold', 'electric', 'acid', 'holy', 'profane', 'true', 'soul'],
  attributes: [
    { id: 'strength', label: '力量' },
    { id: 'dexterity', label: '敏捷' },
    { id: 'stamina', label: '耐力' },
    { id: 'intelligence', label: '智力' },
    { id: 'perception', label: '感知' },
    { id: 'resolve', label: '决心' },
    { id: 'composure', label: '风度' },
    { id: 'manipulation', label: '操控' },
    { id: 'presence', label: '沉着' },
  ],
  skills: [],
  baseAttacks: [
    { id: 'whiteblade', label: '白刃攻击' },
    { id: 'brawl', label: '肉搏攻击' },
    { id: 'semi', label: '半自动射击' },
    { id: 'full', label: '全自动射击' },
    { id: 'bow', label: '弓箭攻击' },
  ],
  attackTypes: ['whiteblade', 'brawl', 'semi', 'full', 'bow', 'custom'],
  damageSeverities: ['B', 'L', 'A'],
  actionCosts: ['standard', 'move', 'swift', 'reaction', 'free'],
  targetScopes: ['any', 'enemy', 'ally', 'self'],
  triggers: [
    'onAttack', 'onHit', 'onDamage', 'onBeforeDamage', 'onDamaged', 'onFatalDamage',
    'onAllyDamaged', 'onCastSpell', 'onMove', 'onHeal',
    'onCombatStart', 'onCombatEnd', 'onRoundStart', 'onRoundEnd', 'onTurnStart', 'onTurnEnd',
    'isEnergyPoolEmpty', 'isEnergyPoolFull', 'isHealthFull', 'isHealthBelow', 'hasBuff',
  ],
  triggerCategories: [
    { id: 'attack', label: '攻击流程' },
    { id: 'damage', label: '受击与伤害' },
    { id: 'action', label: '行动与恢复' },
    { id: 'lifecycle', label: '战斗周期' },
    { id: 'condition', label: '状态条件' },
  ],
  triggerList: [
    { id: 'onAttack', label: '攻击发起时 (onAttack)', description: '发起攻击掷骰时生效（如临时攻击加值）', category: 'attack', scopes: ['attack'] },
    { id: 'onHit', label: '攻击命中时 (onHit)', description: '攻击命中目标后触发（如附加状态、回复或伤害）', category: 'attack', scopes: ['attack'] },
    { id: 'onDamage', label: '造成伤害时 (onDamage)', description: '攻击对目标造成有效伤害后触发', category: 'attack', scopes: ['attack'] },
    { id: 'onBeforeDamage', label: '即将受到伤害时 (onBeforeDamage)', description: '计算出有效伤害、实际扣减生命槽前触发（如自动展开临时生命护盾）', category: 'damage', scopes: ['passive', 'buff'] },
    { id: 'onDamaged', label: '受到伤害时 (onDamaged)', description: '角色受到有效伤害后触发的被动或状态效果', category: 'damage', scopes: ['passive', 'buff'] },
    { id: 'onFatalDamage', label: '受到致命伤害时 (onFatalDamage)', description: '本次伤害导致角色进入死亡或昏厥倒地（完好槽归零）时触发（可配合恢复/临时生命实现不屈锁血）', category: 'damage', scopes: ['passive', 'buff'] },
    { id: 'onAllyDamaged', label: '队友受到伤害时 (onAllyDamaged)', description: '同阵营其他存活单位受到有效伤害后触发（entity.self 为自身，entity.target 为受伤队友）', category: 'damage', scopes: ['passive', 'buff'] },
    { id: 'onCastSpell', label: '施放法术时 (onCastSpell)', description: '角色施放法术（spell）时触发的被动或状态效果', category: 'action', scopes: ['passive', 'buff'] },
    { id: 'onMove', label: '移动时 (onMove)', description: '角色在战斗地图完成移动后触发的被动或状态效果', category: 'action', scopes: ['passive', 'buff'] },
    { id: 'onHeal', label: '受到治疗时 (onHeal)', description: '角色生命槽通过治疗效果实际恢复损伤后触发的被动或状态效果', category: 'action', scopes: ['passive', 'buff'] },
    { id: 'onCombatStart', label: '战斗开始时 (onCombatStart)', description: '遭遇开战、投完先攻进入战斗状态时触发', category: 'lifecycle', scopes: ['passive', 'buff'] },
    { id: 'onCombatEnd', label: '战斗结束时 (onCombatEnd)', description: '战斗结束、持久化角色状态前触发', category: 'lifecycle', scopes: ['passive', 'buff'] },
    { id: 'onRoundStart', label: '大轮开始时 (onRoundStart)', description: '每个大轮开始时按先攻顺序对参战单位触发', category: 'lifecycle', scopes: ['passive', 'buff'] },
    { id: 'onRoundEnd', label: '大轮结束时 (onRoundEnd)', description: '所有参战单位行动完毕、本大轮结束时按先攻顺序触发', category: 'lifecycle', scopes: ['passive', 'buff'] },
    { id: 'onTurnStart', label: '回合开始时 (onTurnStart)', description: '轮到该角色回合开始时触发的被动或状态效果', category: 'lifecycle', scopes: ['passive', 'buff'] },
    { id: 'onTurnEnd', label: '回合结束时 (onTurnEnd)', description: '该角色结束当前回合时触发的被动或状态效果', category: 'lifecycle', scopes: ['passive', 'buff'] },
    { id: 'isEnergyPoolEmpty', label: '能量池为空 (isEnergyPoolEmpty)', description: '状态条件触发器：判断指定 energyPoolId 是否为空（勾选 negate 表示非空），可供 checkTrigger op 调用', category: 'condition', scopes: ['condition'] },
    { id: 'isEnergyPoolFull', label: '能量池已满 (isEnergyPoolFull)', description: '状态条件触发器：判断指定 energyPoolId 是否已满（勾选 negate 表示未满），可供 checkTrigger op 调用', category: 'condition', scopes: ['condition'] },
    { id: 'isHealthFull', label: '生命值全满 (isHealthFull)', description: '状态条件触发器：判断目标是否无任何 B/L/A 损伤（勾选 negate 表示已受伤），可供 checkTrigger op 调用', category: 'condition', scopes: ['condition'] },
    { id: 'isHealthBelow', label: '生命低于阈值 (isHealthBelow)', description: '状态条件触发器：判断目标完好生命百分比是否 <= percent（勾选 negate 表示高于阈值），可供 checkTrigger op 调用', category: 'condition', scopes: ['condition'] },
    { id: 'hasBuff', label: '持有指定状态 (hasBuff)', description: '状态条件触发器：判断目标是否持有指定 buffId 且层数 >= minStacks（勾选 negate 表示未持有），可供 checkTrigger op 调用', category: 'condition', scopes: ['condition'] },
  ],
  opTargets: ['entity.target', 'entity.self'],
  slots: {
    poolBonus: ['inner', 'practice'],
    checkBonus6: ['inner', 'practice', 'gear', 'perfect', 'morale', 'other'],
    bonus7: ['feat', 'inner', 'practice', 'gear', 'perfect', 'morale', 'other'],
    extra6: ['extraInner', 'extraPractice', 'extraGear', 'extraPerfect', 'extraMorale', 'extraOther'],
    skillFields: ['base', 'inner', 'practice', 'gear', 'perfect', 'morale', 'other'],
  },
  ops: [
    { op: 'addBonus', phase: 'calculation', label: '数值加值 (addBonus)', allowInNested: true, allowInBuff: true },
    { op: 'grantAttack', phase: 'structural', label: '注册攻击方式 (grantAttack)', allowInNested: false, allowInBuff: false },
    { op: 'grantSpell', phase: 'structural', label: '注册法术 (grantSpell)', allowInNested: false, allowInBuff: false },
    { op: 'grantEnergyPool', phase: 'structural', label: '注册能量池 (grantEnergyPool)', allowInNested: false, allowInBuff: false },
    { op: 'addBuff', phase: 'runtime', label: '施加状态 (addBuff)', allowInNested: true, allowInBuff: true },
    { op: 'removeBuff', phase: 'runtime', label: '移除状态 (removeBuff)', allowInNested: true, allowInBuff: true },
    { op: 'restoreHealth', phase: 'runtime', label: '恢复生命槽 (restoreHealth)', allowInNested: true, allowInBuff: true },
    { op: 'grantTempHealth', phase: 'runtime', label: '授予临时生命 (grantTempHealth)', allowInNested: true, allowInBuff: true },
    { op: 'dealDamage', phase: 'runtime', label: '固定伤害 (dealDamage)', allowInNested: true, allowInBuff: true },
    { op: 'checkTrigger', phase: 'runtime', label: '条件触发校验 (checkTrigger)', description: '运行期条件 op：调用状态条件型 Trigger，不通过则中止该特性后续 op。', allowInNested: true, allowInBuff: true },
  ],
  buffs: [],
  skillTrees: [],
  commonFeatureParamKinds: ['attribute', 'skill', 'slot', 'number', 'string', 'select'],
  commonFeatures: [],
  existingResources: [],
  sampleTemplates: [],
};

const schema = ref(FALLBACK_SCHEMA);
const schemaLoading = ref(false);
const schemaError = ref('');

const draft = ref(createEmptyDraft('bloodline'));
const overwrite = ref(false);
// 'resource' = 常规写入 resources/<type>/<type>-<id>.md；'sample' = 覆盖保存回 resources/sample/<filename>
const editTargetMode = ref('resource');
const sampleFilename = ref('');

// 双下拉载入状态：下拉 1 = 资源大类（含独立的 sample 模板项），下拉 2 = 该大类目录下的资源
const loadCategory = ref('bloodline');
const loadResourceId = ref('');
const loadingExisting = ref(false);

// 新建资源选择大类弹窗
const newModalOpen = ref(false);
const loadingTemplate = ref(false);

// 底部发送前二次确认弹窗
const confirmModalOpen = ref(false);

// Trigger / Op 字典弹窗（表格 + 搜索 + 分组筛选，不占用主编辑区空间）
const catalogModalOpen = ref(false);
const catalogTab = ref('triggers'); // 'triggers' | 'ops'
const catalogQuery = ref('');
const catalogFilter = ref('all');
const catalogCopiedId = ref('');

const TRIGGER_SCOPE_LABELS = {
  attack: '攻击内嵌',
  passive: '角色被动',
  buff: '状态 Buff',
  condition: '条件校验',
};

const OP_PHASE_LABELS = {
  calculation: '静态数值',
  structural: '结构授予',
  runtime: '战斗运行期',
};

function openCatalogModal(tab = 'triggers') {
  catalogTab.value = tab;
  catalogQuery.value = '';
  catalogFilter.value = 'all';
  catalogModalOpen.value = true;
}

function switchCatalogTab(tab) {
  catalogTab.value = tab;
  catalogFilter.value = 'all';
}

const filteredCatalogTriggers = computed(() => {
  const q = catalogQuery.value.trim().toLowerCase();
  const cat = catalogFilter.value;
  return triggerOptions.value.filter((tr) => {
    if (cat !== 'all' && tr.category !== cat) return false;
    if (!q) return true;
    return (
      String(tr.id || '').toLowerCase().includes(q)
      || String(tr.label || '').toLowerCase().includes(q)
      || String(tr.description || '').toLowerCase().includes(q)
    );
  });
});

const filteredCatalogOps = computed(() => {
  const q = catalogQuery.value.trim().toLowerCase();
  const phase = catalogFilter.value;
  const list = Array.isArray(schema.value.ops) ? schema.value.ops : [];
  return list.filter((item) => {
    if (phase !== 'all' && item.phase !== phase) return false;
    if (!q) return true;
    return (
      String(item.op || '').toLowerCase().includes(q)
      || String(item.label || '').toLowerCase().includes(q)
      || String(item.description || '').toLowerCase().includes(q)
    );
  });
});

async function copyCatalogId(id) {
  if (!id) return;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(id);
      catalogCopiedId.value = id;
      window.setTimeout(() => {
        if (catalogCopiedId.value === id) catalogCopiedId.value = '';
      }, 1500);
    }
  } catch {
    /* ignore clipboard permission errors */
  }
}

const proseTab = ref('split'); // 'edit' | 'split' | 'preview'
const saving = ref(false);
const saveError = ref('');
const saveNotice = ref('');
const copiedNotice = ref('');

// 折叠状态（按 level._key / feature._key 存储，true 表示已折叠）
const collapsedMap = ref({});

function isCollapsed(key) {
  return Boolean(key && collapsedMap.value[key]);
}

function toggleCollapsed(key) {
  if (!key) return;
  collapsedMap.value = {
    ...collapsedMap.value,
    [key]: !collapsedMap.value[key],
  };
}

function setCollapsed(key, value) {
  if (!key) return;
  collapsedMap.value = {
    ...collapsedMap.value,
    [key]: Boolean(value),
  };
}

const triggerOptions = computed(() => normalizeTriggerList(schema.value));
const triggerCategories = computed(() => normalizeTriggerCategories(schema.value));
const eventTriggerOptions = computed(() => triggerOptions.value.filter((tr) => tr.category !== 'condition'));
const triggerGroups = computed(() => groupTriggersByCategory(eventTriggerOptions.value, triggerCategories.value));

function triggerCategoryLabel(categoryId) {
  const found = triggerCategories.value.find((c) => c.id === categoryId);
  return found ? found.label : (categoryId || '其他');
}

function triggerDescription(conditionId) {
  const found = triggerOptions.value.find((item) => item.id === conditionId);
  return found?.description || '';
}

const maxLevelCap = computed(() => {
  const found = (schema.value.resourceTypes || []).find((t) => t.value === draft.value.type);
  return found ? found.levelMax : defaultLevelMaxForType(draft.value.type);
});

const currentTypeLabel = computed(() => {
  const found = (schema.value.resourceTypes || []).find((t) => t.value === draft.value.type);
  return found ? `${found.label} (${found.value})` : draft.value.type;
});

const canonicalFilename = computed(() => buildCanonicalFilename(draft.value.type, draft.value.id));

const targetRelativePath = computed(() => {
  if (editTargetMode.value === 'sample' && sampleFilename.value) {
    return `resources/sample/${sampleFilename.value}`;
  }
  if (draft.value.type === 'skillTree') {
    const safeId = String(draft.value.id || '').trim() || '<id>';
    return `resources/skill/${safeId}/skilltree-${safeId}.md`;
  }
  const treeId = String(draft.value.skillTree || '').trim();
  if (draft.value.type === 'skill' && treeId) {
    return `resources/skill/${treeId}/${canonicalFilename.value}`;
  }
  return `resources/${draft.value.type}/${canonicalFilename.value}`;
});

const sampleTemplatesList = computed(() => (
  Array.isArray(schema.value.sampleTemplates) ? schema.value.sampleTemplates : []
));

const resourcesByCategory = computed(() => {
  const map = new Map();
  for (const t of (schema.value.resourceTypes || [])) {
    map.set(t.value, []);
  }
  for (const r of (schema.value.existingResources || [])) {
    // 防御性过滤：只收录所属大类目录内的资源，排除 sample/ 目录
    if (String(r.relativePath || '').replace(/\\/g, '/').startsWith('sample/')) continue;
    if (!map.has(r.type)) map.set(r.type, []);
    map.get(r.type).push(r);
  }
  return map;
});

const filteredLoadResources = computed(() => {
  if (loadCategory.value === 'sample') {
    return sampleTemplatesList.value.map((s) => ({
      value: s.filename,
      label: `${s.filename} · ${s.name} (${s.type})`,
    }));
  }
  return (resourcesByCategory.value.get(loadCategory.value) || []).map((r) => ({
    value: r.id,
    label: `${r.name} (${r.id})`,
  }));
});

watch(filteredLoadResources, (list) => {
  if (!list.some((item) => item.value === loadResourceId.value)) {
    loadResourceId.value = list.length ? list[0].value : '';
  }
}, { immediate: true });

const compiledMarkdown = computed(() => compileResourceMarkdown(draft.value));
const renderedProseHtml = computed(() => renderMarkdownHtml(draft.value.prose || ''));

async function fetchSchema() {
  schemaLoading.value = true;
  schemaError.value = '';
  try {
    const data = await api.resources.schema();
    if (data && Array.isArray(data.ops)) {
      schema.value = { ...FALLBACK_SCHEMA, ...data };
    }
  } catch (e) {
    schemaError.value = `拉取后端 schema 失败（已使用内置兜底字典）：${friendlyError(e)}`;
  } finally {
    schemaLoading.value = false;
  }
}

function onTypeChange() {
  const cap = maxLevelCap.value;
  draft.value.levelMax = cap;
  if (draft.value.type === 'commonFeature') {
    draft.value.levels = [];
    draft.value.features = [];
    draft.value.nodes = [];
    if (!Array.isArray(draft.value.params)) draft.value.params = [];
    if (!Array.isArray(draft.value.ops)) draft.value.ops = [];
  } else if (draft.value.type === 'skillTree') {
    draft.value.levels = [];
    draft.value.features = [];
    if (!Array.isArray(draft.value.nodes)) draft.value.nodes = [];
  } else if (draft.value.type === 'buff') {
    draft.value.levels = [];
    if (!Array.isArray(draft.value.features)) draft.value.features = [];
  } else {
    if (!Array.isArray(draft.value.levels) || !draft.value.levels.length) {
      draft.value.levels = [createEmptyLevel(1)];
    } else {
      draft.value.levels = draft.value.levels.filter((lvl) => lvl.level <= cap);
      if (!draft.value.levels.length) draft.value.levels = [createEmptyLevel(1)];
    }
  }
}

const commonFeaturesList = computed(() => (
  Array.isArray(schema.value.commonFeatures) ? schema.value.commonFeatures : []
));

function findCommonFeature(refId) {
  return commonFeaturesList.value.find((cf) => cf.id === refId) || null;
}

function addCommonParam() {
  if (!Array.isArray(draft.value.params)) draft.value.params = [];
  draft.value.params.push(createEmptyCommonParam(draft.value.params.length + 1));
}

function removeCommonParam(idx) {
  if (!Array.isArray(draft.value.params)) return;
  draft.value.params.splice(idx, 1);
}

function addCommonOp(opName = 'addBonus') {
  if (!Array.isArray(draft.value.ops)) draft.value.ops = [];
  draft.value.ops.push(createEmptyOp(opName));
}

function removeCommonOp(idx) {
  if (!Array.isArray(draft.value.ops)) return;
  draft.value.ops.splice(idx, 1);
}

function addCommonFeatureRefToLevel(level) {
  const defaultCf = commonFeaturesList.value[0] || null;
  level.features.push(createEmptyFeatureRef(defaultCf));
  setCollapsed(level._key, false);
}

function onFeatureRefChange(feat) {
  const cf = findCommonFeature(feat.ref);
  const nextParams = {};
  for (const p of cf?.params || []) {
    nextParams[p.key] = p.default !== undefined && p.default !== null ? p.default : '';
  }
  feat.params = nextParams;
}

const SLOT_LABEL_PREVIEW = { inner: '内在', practice: '修行', gear: '器械', perfect: '完美', morale: '士气', other: '其它' };

function previewCommonRefDescription(feat) {
  const cf = findCommonFeature(feat.ref);
  if (!cf) return '';
  const tpl = (feat.description && feat.description.trim()) || cf.description || '';
  if (!tpl) return '';
  const params = feat.params || {};
  const defByKey = new Map((cf.params || []).map((p) => [p.key, p]));
  const attrMap = new Map((schema.value.attributes || []).map((a) => [a.id, a.label]));
  const skillMap = new Map((schema.value.skills || []).map((s) => [s.id, s.label]));
  const hasVal = (v) => v !== undefined && v !== null && String(v).trim() !== '';

  let out = tpl.replace(/\{\{#if\s+([a-zA-Z_][a-zA-Z0-9_]*)\}\}([\s\S]*?)\{\{\/if\}\}/g, (_, k, inner) => (
    hasVal(params[k]) ? inner : ''
  ));
  out = out.replace(/\{\{([a-zA-Z_][a-zA-Z0-9_]*)\}\}/g, (full, token) => {
    if (token.endsWith('Label')) {
      const baseKey = token.slice(0, -5);
      const def = defByKey.get(baseKey);
      const val = params[baseKey];
      if (!hasVal(val)) return '';
      if (def?.kind === 'attribute') return attrMap.get(val) || String(val);
      if (def?.kind === 'skill') return skillMap.get(val) || String(val);
      if (def?.kind === 'slot') return SLOT_LABEL_PREVIEW[val] || String(val);
      return String(val);
    }
    return hasVal(params[token]) ? String(params[token]) : '';
  });
  return out;
}

function addSkillTreeNode() {
  if (!Array.isArray(draft.value.nodes)) draft.value.nodes = [];
  draft.value.nodes.push(createEmptySkillTreeNode());
}

function removeSkillTreeNode(idx) {
  if (!Array.isArray(draft.value.nodes)) return;
  draft.value.nodes.splice(idx, 1);
}

function moveSkillTreeNode(idx, delta) {
  if (!Array.isArray(draft.value.nodes)) return;
  const target = idx + delta;
  if (target < 0 || target >= draft.value.nodes.length) return;
  const copy = [...draft.value.nodes];
  const [item] = copy.splice(idx, 1);
  copy.splice(target, 0, item);
  draft.value.nodes = copy;
}

function openNewResourceModal() {
  saveError.value = '';
  newModalOpen.value = true;
}

async function createFromTemplate(type) {
  loadingTemplate.value = true;
  saveError.value = '';
  saveNotice.value = '';
  try {
    const res = await api.resources.template(type);
    if (res && res.template) {
      draft.value = draftFromResourceDefinition(res.template);
      editTargetMode.value = 'resource';
      sampleFilename.value = '';
      overwrite.value = false;
      newModalOpen.value = false;
      saveNotice.value = `已按模板 ${res.relativePath} 新建「${type}」草稿，请修改资源 id、名称与具体内容后再保存。`;
      return;
    }
    throw new Error('后端未返回模板内容');
  } catch (e) {
    // 兜底：若后端未启动或无模板，创建空白草稿并提示错误
    draft.value = createEmptyDraft(type);
    editTargetMode.value = 'resource';
    sampleFilename.value = '';
    overwrite.value = false;
    newModalOpen.value = false;
    saveError.value = `读取模板 sample${type[0].toUpperCase()}${type.slice(1)}.md 失败（已回退为空白草稿）：${friendlyError(e)}`;
  } finally {
    loadingTemplate.value = false;
  }
}

async function loadExisting() {
  if (!loadCategory.value || !loadResourceId.value) return;
  saveError.value = '';
  saveNotice.value = '';
  loadingExisting.value = true;
  try {
    if (loadCategory.value === 'sample') {
      const res = await api.resources.getSample(loadResourceId.value);
      if (res && res.template) {
        draft.value = draftFromResourceDefinition(res.template);
        editTargetMode.value = 'sample';
        sampleFilename.value = res.filename;
        overwrite.value = true;
        saveNotice.value = `已载入模板 ${res.relativePath}（编辑模板模式），保存时将覆盖写回 resources/sample/${res.filename}。`;
      }
      return;
    }

    let def;
    if (loadCategory.value === 'buff') {
      const res = await api.resources.getBuff(loadResourceId.value);
      def = res && res.buff;
    } else if (loadCategory.value === 'skillTree') {
      const res = await api.resources.getSkillTree(loadResourceId.value);
      def = res && res.skillTree;
    } else if (loadCategory.value === 'commonFeature') {
      const res = await api.resources.getCommonFeature(loadResourceId.value);
      def = res && res.commonFeature;
    } else {
      const res = await api.resources.get(loadResourceId.value);
      def = res && res.resource;
    }
    if (def) {
      draft.value = draftFromResourceDefinition(def);
      editTargetMode.value = 'resource';
      sampleFilename.value = '';
      overwrite.value = false;
      saveNotice.value = `已载入 [${def.type}] ${def.name}（${def.id}）。保存时将按规范写入 ${targetRelativePath.value}。`;
    }
  } catch (e) {
    saveError.value = `载入失败：${friendlyError(e)}`;
  } finally {
    loadingExisting.value = false;
  }
}

// ---- Level / Feature / Effect 操作 ----

function addLevel() {
  const existing = draft.value.levels.map((l) => Number(l.level) || 0);
  let nextNum = existing.length ? Math.max(...existing) + 1 : 1;
  if (nextNum > maxLevelCap.value) nextNum = maxLevelCap.value;
  if (draft.value.levelMax < nextNum) draft.value.levelMax = nextNum;
  draft.value.levels.push(createEmptyLevel(nextNum));
}

function removeLevel(idx) {
  draft.value.levels.splice(idx, 1);
}

function addFeatureToLevel(level) {
  const nextIdx = level.features.length + 1;
  level.features.push(createEmptyFeature(nextIdx, `lv${level.level}-feature`));
  setCollapsed(level._key, false);
}

function removeFeatureFromLevel(level, idx) {
  level.features.splice(idx, 1);
}

function addOpToFeature(feature, opName = 'addBonus') {
  feature.ops.push(createEmptyOp(opName));
  setCollapsed(feature._key, false);
}

function removeOpFromFeature(feature, idx) {
  feature.ops.splice(idx, 1);
}

function addBuffFeature() {
  const nextIdx = draft.value.features.length + 1;
  draft.value.features.push(createEmptyFeature(nextIdx, 'buff-feature'));
}

function removeBuffFeature(idx) {
  draft.value.features.splice(idx, 1);
}

function insertProseTemplate() {
  const title = draft.value.name || '资源名称';
  const lines = [
    `# ${title}`,
    '',
    draft.value.summary || '在此填写资源背景与核心机制说明。',
    '',
  ];
  if (draft.value.type !== 'buff') {
    for (const lvl of draft.value.levels) {
      lines.push(`## Lv.${lvl.level}${lvl.name ? ` · ${lvl.name}` : ''}`);
      lines.push('');
      if (lvl.price || lvl.rank || lvl.prerequisite) {
        const meta = [
          lvl.rank ? `评级：${lvl.rank}` : '',
          lvl.price ? `价格：${lvl.price}` : '',
          lvl.prerequisite ? `前提：${lvl.prerequisite}` : '',
        ].filter(Boolean).join(' ｜ ');
        lines.push(`> ${meta}`);
        lines.push('');
      }
      for (const f of lvl.features) {
        lines.push(`- **${f.name || f.id}**：`);
      }
      lines.push('');
    }
  }
  draft.value.prose = lines.join('\n').trim();
}

async function copyCompiled() {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(compiledMarkdown.value);
      copiedNotice.value = '已复制 YAML+MD 到剪贴板';
      window.setTimeout(() => { copiedNotice.value = ''; }, 2000);
    }
  } catch (e) {
    saveError.value = '复制失败，请手动全选下方源码复制。';
  }
}

function requestSaveConfirmation() {
  saveError.value = '';
  saveNotice.value = '';
  if (!draft.value.id.trim() || !draft.value.name.trim()) {
    saveError.value = '请先填写资源唯一 id 与资源名称 name。';
    return;
  }
  confirmModalOpen.value = true;
}

async function confirmSaveToBackend() {
  confirmModalOpen.value = false;
  saveError.value = '';
  saveNotice.value = '';
  saving.value = true;
  try {
    const definition = buildFrontMatterObject(draft.value);
    const payload = {
      definition,
      prose: draft.value.prose || '',
      overwrite: overwrite.value,
    };
    if (editTargetMode.value === 'sample' && sampleFilename.value) {
      payload.targetDir = 'sample';
      payload.filename = sampleFilename.value;
    }
    const res = await api.resources.author(payload);
    saveNotice.value = `保存成功！后端已拼接并写入 resources/${res.relativePath}（资源版本 ${res.version}），资源列表已即时刷新。`;
    await fetchSchema();
  } catch (e) {
    if (e && e.status === 409) {
      saveError.value = `文件已存在（${e.details?.relativePath || targetRelativePath.value}）。如需覆盖请勾选底部「允许覆盖同名文件」后重试。`;
    } else {
      saveError.value = friendlyError(e);
    }
  } finally {
    saving.value = false;
  }
}

onMounted(fetchSchema);
</script>

<template>
  <header class="masthead">
    <h1>编写资源</h1>
    <p class="subtitle">
      开发期模块化资源编写器：拉取后端 <code>opList</code>、<code>triggerList</code> 与标准模板，逐层构建 Level → Feature → Effect(Op) 与 Markdown 正文，提交给后端按规范文件名拼接写入。
    </p>
  </header>

  <!-- 共享 datalist（Buff 与技能树选择建议） -->
  <datalist id="editor-buffs">
    <option v-for="b in schema.buffs" :key="b.id" :value="b.id">{{ b.name }}（{{ b.persistence }}）</option>
  </datalist>
  <datalist id="editor-skill-trees">
    <option v-for="t in schema.skillTrees" :key="t.id" :value="t.id">{{ t.name }}</option>
  </datalist>
  <datalist id="editor-existing-skills">
    <option v-for="sk in (resourcesByCategory.get('skill') || [])" :key="sk.id" :value="sk.id">
      {{ sk.name }} ({{ sk.id }})
    </option>
  </datalist>

  <div class="adv-editor-page">
    <p v-if="schemaError" class="adv-alert adv-alert-error">{{ schemaError }}</p>
    <p v-if="saveError" class="adv-alert adv-alert-error">{{ saveError }}</p>
    <p v-if="saveNotice" class="adv-alert adv-alert-info">{{ saveNotice }}</p>

    <!-- 顶部工作区：双下拉载入已有资源 + 右上角蓝色圆角新建资源按钮 -->
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>
            工作区与目标文件
            <span v-if="editTargetMode === 'sample'" class="adv-badge adv-badge-accent" style="margin-left:8px;">编辑模板</span>
          </h2>
          <p class="adv-hint">
            <template v-if="editTargetMode === 'sample'">
              当前正在直接编辑模板文件，保存时将由后端拼接并写回 <code>{{ targetRelativePath }}</code>。
            </template>
            <template v-else>
              保存时将由后端按规范拼接写入 <code>{{ targetRelativePath }}</code>（命名规则：<code>ResourceType-resourceid.md</code>）。
            </template>
          </p>
        </div>
        <div class="adv-actions">
          <button type="button" class="adv-btn ghost small" @click="openCatalogModal('triggers')">
            Trigger / Op 字典（{{ triggerOptions.length }} / {{ (schema.ops || []).length }}）
          </button>
          <button type="button" class="adv-btn ghost small" :disabled="schemaLoading" @click="fetchSchema">
            {{ schemaLoading ? '刷新字典中…' : '刷新后端字典' }}
          </button>
          <button type="button" class="adv-btn primary adv-btn-pill" @click="openNewResourceModal">
            + 新建资源
          </button>
        </div>
      </div>

      <div class="adv-form-grid three">
        <label class="adv-field">
          <span>1. 选择资源大类</span>
          <select v-model="loadCategory" class="adv-input">
            <option v-for="t in schema.resourceTypes" :key="t.value" :value="t.value">
              {{ t.label }} ({{ t.value }} · {{ (resourcesByCategory.get(t.value) || []).length }})
            </option>
            <option value="sample">
              模板资源 (sample · {{ sampleTemplatesList.length }})
            </option>
          </select>
        </label>
        <label class="adv-field">
          <span>2. 选择该大类下的资源</span>
          <div style="display:flex;gap:6px;">
            <select v-model="loadResourceId" class="adv-input" :disabled="!filteredLoadResources.length">
              <option v-if="!filteredLoadResources.length" value="">该目录暂无文件</option>
              <option v-for="item in filteredLoadResources" :key="item.value" :value="item.value">
                {{ item.label }}
              </option>
            </select>
            <button
              type="button"
              class="adv-btn ghost small"
              :disabled="!loadResourceId || loadingExisting"
              @click="loadExisting"
            >
              {{ loadingExisting ? '载入中…' : '载入' }}
            </button>
          </div>
        </label>
        <div class="adv-field">
          <span>{{ editTargetMode === 'sample' ? '模板保存路径（写回 sample 目录）' : '规范保存路径（只读，由后端拼接）' }}</span>
          <div class="adv-editor-path-pill">
            <code>{{ targetRelativePath }}</code>
          </div>
        </div>
      </div>
    </section>

    <!-- 卡片一：基础信息与展示元信息 -->
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>1. 资源基础信息与元信息</h2>
          <p class="adv-hint">决定所属目录（<code>type</code>）、规范文件名（<code>{{ canonicalFilename }}</code>）与列表/详情页展示字段。</p>
        </div>
        <span class="adv-badge adv-badge-accent">{{ draft.type }}</span>
      </div>

      <div class="adv-form-grid four">
        <label class="adv-field">
          <span>资源大类 type *</span>
          <select v-model="draft.type" class="adv-input" @change="onTypeChange">
            <option v-for="t in schema.resourceTypes" :key="t.value" :value="t.value">
              {{ t.label }} ({{ t.value }} · 上限 {{ t.levelMax }})
            </option>
          </select>
        </label>
        <label class="adv-field">
          <span>资源唯一 id *</span>
          <input v-model="draft.id" class="adv-input" type="text" placeholder="例如 samplebloodline" />
        </label>
        <label class="adv-field">
          <span>资源名称 name *</span>
          <input v-model="draft.name" class="adv-input" type="text" placeholder="例如 龙裔血统" />
        </label>
        <label v-if="draft.type === 'buff'" class="adv-field">
          <span>持久化策略 persistence</span>
          <select v-model="draft.persistence" class="adv-input">
            <option v-for="p in schema.buffPersistence" :key="p" :value="p">{{ p }}</option>
          </select>
        </label>
        <label v-else-if="draft.type === 'commonFeature'" class="adv-field">
          <span>参数 / Effect 数量</span>
          <div class="adv-editor-path-pill">
            {{ (draft.params || []).length }} 个参数 · {{ (draft.ops || []).length }} 个 Effect
          </div>
        </label>
        <label v-else-if="draft.type === 'skillTree'" class="adv-field">
          <span>节点数量</span>
          <div class="adv-editor-path-pill">共 {{ (draft.nodes || []).length }} 个专属技能节点</div>
        </label>
        <label v-else-if="draft.type === 'skill'" class="adv-field">
          <span>技能等级 rank（如 D / C / B / A / S / 无级别）</span>
          <input v-model="draft.rank" class="adv-input" type="text" list="editor-ranks" placeholder="例如 C / D / 无级别" />
        </label>
        <label v-else class="adv-field">
          <span>等级上限 levelMax（1~{{ maxLevelCap }}）</span>
          <input v-model.number="draft.levelMax" class="adv-input" type="number" min="1" :max="maxLevelCap" step="1" />
        </label>
      </div>

      <!-- item 专用字段 -->
      <div v-if="draft.type === 'item'" class="adv-form-grid four">
        <label class="adv-field">
          <span>物品分类 itemKind *</span>
          <select v-model="draft.itemKind" class="adv-input">
            <option value="equipment">equipment（装备）</option>
            <option value="consumable">consumable（消耗品）</option>
          </select>
        </label>
        <template v-if="draft.itemKind === 'consumable'">
          <label class="adv-field">
            <span>使用动作 actionCost</span>
            <select v-model="draft.actionCost" class="adv-input">
              <option v-for="c in schema.actionCosts" :key="c" :value="c">{{ c }}</option>
            </select>
          </label>
          <label class="adv-field">
            <span>目标阵营 targetScope</span>
            <select v-model="draft.targetScope" class="adv-input">
              <option v-for="sc in schema.targetScopes" :key="sc" :value="sc">{{ sc }}</option>
            </select>
          </label>
          <label class="adv-field">
            <span>使用射程 rangeCells</span>
            <input v-model.number="draft.rangeCells" class="adv-input" type="number" min="0" step="1" />
          </label>
        </template>
      </div>

      <!-- buff 专用字段 -->
      <div v-if="draft.type === 'buff'" class="adv-form-grid three">
        <label class="adv-field adv-field-end">
          <label class="adv-editor-check">
            <input v-model="draft.stackable" type="checkbox" />
            <span>允许叠层 stackable</span>
          </label>
        </label>
        <label class="adv-field">
          <span>层数上限 maxStacks（留空=不封顶）</span>
          <input v-model="draft.maxStacks" class="adv-input" type="number" min="1" step="1" placeholder="不封顶" />
        </label>
        <label class="adv-field">
          <span>备注 note</span>
          <input v-model="draft.note" class="adv-input" type="text" placeholder="状态简注" />
        </label>
      </div>

      <!-- 展示元信息（可选） -->
      <datalist id="editor-ranks">
        <option v-for="r in schema.ranks" :key="r" :value="r" />
      </datalist>
      <div v-if="draft.type !== 'buff' && draft.type !== 'skillTree' && draft.type !== 'commonFeature'" class="adv-form-grid" :class="draft.type === 'skill' ? 'three' : 'four'">
        <label class="adv-field">
          <span>本质 essence</span>
          <input v-model="draft.essence" class="adv-input" type="text" list="editor-essences" placeholder="科幻 / 魔幻 / 特异 / 通用" />
          <datalist id="editor-essences">
            <option v-for="e in schema.essences" :key="e" :value="e" />
          </datalist>
        </label>
        <label v-if="draft.type !== 'skill'" class="adv-field">
          <span>评级 rank</span>
          <input v-model="draft.rank" class="adv-input" type="text" list="editor-ranks" placeholder="D / D~C / 无支线" />
        </label>
        <label class="adv-field">
          <span>价格 price</span>
          <input v-model="draft.price" class="adv-input" type="text" placeholder="D+1000 / 500" />
        </label>
        <label class="adv-field">
          <span>前提 prerequisite</span>
          <input v-model="draft.prerequisite" class="adv-input" type="text" placeholder="无 / 智力4，神秘学3" />
        </label>
      </div>

      <div class="adv-form-grid three">
        <label class="adv-field">
          <span>一句话简介 summary</span>
          <input v-model="draft.summary" class="adv-input" type="text" placeholder="用于资源目录列表和详情导语展示" />
        </label>
        <label class="adv-field">
          <span>标签 tags（逗号或空格分隔）</span>
          <input v-model="draft.tagsText" class="adv-input" type="text" placeholder="例如：塑能, 火焰, 远程" />
        </label>
        <label v-if="draft.type !== 'buff' && draft.type !== 'item' && draft.type !== 'skillTree' && draft.type !== 'commonFeature'" class="adv-field">
          <span>{{ draft.type === 'skill' ? '所属技能树 skillTree（留空=普通技能）' : '关联技能树 skillTree（可选）' }}</span>
          <input
            v-model="draft.skillTree"
            class="adv-input"
            type="text"
            list="editor-skill-trees"
            :placeholder="draft.type === 'skill' ? '留空存至 skill/，填树 ID 存至 skill/<treeId>/' : '例如 sapphire-star'"
          />
        </label>
      </div>
    </section>

    <!-- 卡片二：模块化层级构建（Levels → Features → Effects / Ops） -->
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>
            2. 模块化结构编写（{{ draft.type === 'commonFeature' ? '通用特性参数 params[] & Effect 模板' : (draft.type === 'skillTree' ? '技能树专属节点 nodes[]' : ((draft.type === 'buff' || draft.type === 'skill') ? 'Features → Effect → Op' : 'Level → Feature → Effect → Op')) }}）
          </h2>
          <p class="adv-hint">
            <template v-if="draft.type === 'commonFeature'">
              定义可被任意资源引用的通用特性：声明覆写参数（params），并在描述与 op 中使用 <code>&#123;&#123;param&#125;&#125;</code> / <code>&#123;&#123;paramLabel&#125;&#125;</code> 占位符。
            </template>
            <template v-else-if="draft.type === 'skillTree'">
              编排该技能树的专属技能节点（每个 skillId 只能被唯一一棵技能树引用，按列表顺序展示）。
            </template>
            <template v-else-if="draft.type === 'buff'">
              直接为 Buff 添加特性与 Effect（允许 addBonus 与运行期 op，不可嵌套 grant* 结构类 op）。
            </template>
            <template v-else-if="draft.type === 'skill'">
              技能不设等级上限（由上方「技能等级」标识），直接在此添加特性（Feature）与 Effect 调用后端 op。
            </template>
            <template v-else>
              可按等级逐层展开：在每个 Level 下创建任意数量的特性（Feature），或直接「+ 引用通用特性」覆写参数。
            </template>
          </p>
        </div>
        <div v-if="draft.type === 'commonFeature'" class="adv-actions">
          <button type="button" class="adv-btn ghost small" @click="addCommonParam">+ 添加参数</button>
          <button type="button" class="adv-btn primary small" @click="addCommonOp('addBonus')">+ 添加 Effect (Op)</button>
        </div>
        <button v-else-if="draft.type === 'skillTree'" type="button" class="adv-btn primary small" @click="addSkillTreeNode">
          + 添加技能节点
        </button>
        <button v-else-if="draft.type === 'buff'" type="button" class="adv-btn primary small" @click="addBuffFeature">
          + 添加特性
        </button>
        <button
          v-else-if="draft.type === 'skill'"
          type="button"
          class="adv-btn primary small"
          @click="draft.levels[0] ? addFeatureToLevel(draft.levels[0]) : addLevel()"
        >
          + 添加特性
        </button>
        <button
          v-else
          type="button"
          class="adv-btn primary small"
          :disabled="draft.levels.length >= maxLevelCap"
          @click="addLevel"
        >
          + 添加等级 (Level)
        </button>
      </div>

      <!-- CommonFeature 模式：参数 + 描述模板 + Op 模板 -->
      <template v-if="draft.type === 'commonFeature'">
        <label class="adv-field">
          <span>特性效果描述模板 description（支持 &#123;&#123;key&#125;&#125;、&#123;&#123;keyLabel&#125;&#125; 与 &#123;&#123;#if key&#125;&#125;...&#123;&#123;/if&#125;&#125;）</span>
          <textarea
            v-model="draft.description"
            class="adv-input"
            rows="2"
            placeholder="例如：获得 {{rank}} 级施法等级，用于满足对应评级法术与施法相关前提。"
          ></textarea>
        </label>

        <div class="adv-editor-feature-card">
          <div class="adv-editor-subhead">
            <b>覆写参数声明 params[]（{{ (draft.params || []).length }} 个）</b>
            <button type="button" class="adv-btn ghost small" @click="addCommonParam">+ 添加参数</button>
          </div>
          <div v-if="!(draft.params || []).length" class="adv-hint">无覆写参数（引用时无需填写参数）。</div>
          <div v-for="(p, pIdx) in draft.params" :key="p._key" class="adv-form-grid five" style="align-items:end;margin-top:8px;">
            <label class="adv-field">
              <span>参数键 key *</span>
              <input v-model="p.key" class="adv-input" type="text" placeholder="attr1 / rank" />
            </label>
            <label class="adv-field">
              <span>显示名 label</span>
              <input v-model="p.label" class="adv-input" type="text" placeholder="属性 1" />
            </label>
            <label class="adv-field">
              <span>类型 kind</span>
              <select v-model="p.kind" class="adv-input">
                <option v-for="k in (schema.commonFeatureParamKinds || ['attribute', 'skill', 'slot', 'number', 'string', 'select'])" :key="k" :value="k">
                  {{ k }}
                </option>
              </select>
            </label>
            <label class="adv-field">
              <span>默认值 default</span>
              <input v-model="p.defaultValue" class="adv-input" type="text" placeholder="可选" />
            </label>
            <div class="adv-actions" style="justify-content:space-between;">
              <label class="adv-editor-check">
                <input v-model="p.required" type="checkbox" />
                <span>必填</span>
              </label>
              <button type="button" class="adv-btn danger small" @click="removeCommonParam(pIdx)">删</button>
            </div>
            <label v-if="p.kind === 'select'" class="adv-field" style="grid-column: 1 / -1;">
              <span>可选项 options（逗号或空格分隔，如 D, C, B, A, S）</span>
              <input v-model="p.optionsText" class="adv-input" type="text" placeholder="D, C, B, A, S" />
            </label>
          </div>
        </div>

        <div class="adv-editor-feature-card">
          <div class="adv-editor-subhead">
            <b>Effect (Op) 模板 ops[]（{{ (draft.ops || []).length }} 个）</b>
            <button type="button" class="adv-btn ghost small" @click="addCommonOp('addBonus')">+ 添加 Effect (Op)</button>
          </div>
          <div v-if="!(draft.ops || []).length" class="adv-hint">当前无自动结算 op（ops: []，仅作纯文本通用特性）。</div>
          <ResourceOpEditor
            v-for="(op, opIdx) in draft.ops"
            :key="op._key"
            :op="op"
            :index="opIdx"
            :schema="schema"
            :has-parent-trigger="draft.hasTrigger"
            :nested="false"
            @remove="removeCommonOp(opIdx)"
          />
        </div>
      </template>

      <!-- SkillTree 模式：节点编排 -->
      <template v-else-if="draft.type === 'skillTree'">
        <div v-if="!(draft.nodes || []).length" class="adv-state-box adv-empty">
          <strong>暂未添加专属技能节点（nodes: []）</strong>
          <span>先编写并保存对应专属 skill，再点击右上角「+ 添加技能节点」将其编入本技能树。</span>
        </div>
        <div
          v-for="(node, nIdx) in draft.nodes"
          :key="node._key"
          class="adv-editor-feature-card"
        >
          <div class="adv-editor-subhead">
            <b>节点 #{{ nIdx + 1 }}：{{ node.skillId || '未选择技能' }}</b>
            <div class="adv-actions">
              <button type="button" class="adv-btn ghost small" :disabled="nIdx === 0" @click="moveSkillTreeNode(nIdx, -1)">上移</button>
              <button type="button" class="adv-btn ghost small" :disabled="nIdx >= draft.nodes.length - 1" @click="moveSkillTreeNode(nIdx, 1)">下移</button>
              <button type="button" class="adv-btn danger small" @click="removeSkillTreeNode(nIdx)">删除节点</button>
            </div>
          </div>
          <div class="adv-form-grid five">
            <label class="adv-field">
              <span>技能 ID skillId *</span>
              <input v-model="node.skillId" class="adv-input" type="text" list="editor-existing-skills" placeholder="例如 material-gathering" />
            </label>
            <label class="adv-field">
              <span>节点评级 rank</span>
              <input v-model="node.rank" class="adv-input" type="text" list="editor-ranks" placeholder="D / C / B" />
            </label>
            <label class="adv-field">
              <span>解锁所需母资源等级 requiredLevel</span>
              <input v-model.number="node.requiredLevel" class="adv-input" type="number" min="1" step="1" />
            </label>
            <label class="adv-field adv-field-end">
              <label class="adv-editor-check">
                <input v-model="node.free" type="checkbox" />
                <span>开启技能树免费赠送 free</span>
              </label>
            </label>
            <label class="adv-field">
              <span>节点备注 note</span>
              <input v-model="node.note" class="adv-input" type="text" placeholder="可选说明" />
            </label>
          </div>
        </div>
      </template>

      <!-- Buff 模式：直接 Features -->
      <template v-else-if="draft.type === 'buff'">
        <div v-if="!draft.features.length" class="adv-state-box adv-empty">
          <strong>暂未配置特性（features: []）</strong>
          <span>可直接保存留空，或点击右上角「+ 添加特性」编写模块化 Effect-op。</span>
        </div>
        <div
          v-for="(feat, fIdx) in draft.features"
          :key="feat._key"
          class="adv-editor-feature-card"
          :class="{ 'is-collapsed': isCollapsed(feat._key) }"
        >
          <div class="adv-editor-subhead">
            <button
              type="button"
              class="adv-editor-collapse-btn"
              :aria-expanded="!isCollapsed(feat._key)"
              @click="toggleCollapsed(feat._key)"
            >
              <span class="adv-editor-chevron">{{ isCollapsed(feat._key) ? '▸' : '▾' }}</span>
              <b>特性 #{{ fIdx + 1 }}：{{ feat.name || feat.id || '未命名特性' }}（{{ feat.ops.length }} 个 Effect）</b>
            </button>
            <div class="adv-actions">
              <button type="button" class="adv-btn ghost small" @click="addOpToFeature(feat, 'addBonus')">+ Effect (Op)</button>
              <button type="button" class="adv-btn danger small" @click="removeBuffFeature(fIdx)">删除特性</button>
            </div>
          </div>
          <template v-if="!isCollapsed(feat._key)">
            <div class="adv-form-grid three">
              <label class="adv-field">
                <span>特性 id *</span>
                <input v-model="feat.id" class="adv-input" type="text" />
              </label>
              <label class="adv-field">
                <span>特性名称 name *</span>
                <input v-model="feat.name" class="adv-input" type="text" />
              </label>
              <label class="adv-field">
                <span>触发条件 trigger（后端 triggerList）</span>
                <div style="display:flex;gap:6px;align-items:center;">
                  <input v-model="feat.hasTrigger" type="checkbox" />
                  <select
                    v-model="feat.triggerCondition"
                    class="adv-input"
                    :disabled="!feat.hasTrigger"
                  >
                    <optgroup v-for="grp in triggerGroups" :key="grp.id" :label="grp.label">
                      <option v-for="tr in grp.items" :key="tr.id" :value="tr.id">
                        {{ tr.label }}
                      </option>
                    </optgroup>
                  </select>
                </div>
                <small v-if="feat.hasTrigger && triggerDescription(feat.triggerCondition)" class="adv-hint">
                  {{ triggerDescription(feat.triggerCondition) }}
                </small>
              </label>
            </div>
            <label class="adv-field">
              <span>特性效果描述 description（可选）</span>
              <textarea
                v-model="feat.description"
                class="adv-input"
                rows="2"
                placeholder="填写该特性的规则/效果文本描述"
              ></textarea>
            </label>
            <ResourceOpEditor
              v-for="(op, opIdx) in feat.ops"
              :key="op._key"
              :op="op"
              :index="opIdx"
              :schema="schema"
              :has-parent-trigger="feat.hasTrigger"
              :nested="true"
              @remove="removeOpFromFeature(feat, opIdx)"
            />
          </template>
        </div>
      </template>

      <!-- 普通资源模式：Levels → Features → Effects(Ops) -->
      <template v-else>
        <div v-if="!draft.levels.length" class="adv-state-box adv-empty">
          <strong>暂无等级</strong>
          <span>点击右上角「+ 添加等级」创建 Level 1。</span>
        </div>

        <div
          v-for="(lvl, lIdx) in draft.levels"
          :key="lvl._key"
          :class="draft.type === 'skill' ? 'adv-editor-skill-body' : ['adv-editor-level-card', { 'is-collapsed': isCollapsed(lvl._key) }]"
        >
          <div v-if="draft.type !== 'skill'" class="adv-editor-level-head">
            <button
              type="button"
              class="adv-editor-collapse-btn"
              :aria-expanded="!isCollapsed(lvl._key)"
              @click="toggleCollapsed(lvl._key)"
            >
              <span class="adv-editor-chevron">{{ isCollapsed(lvl._key) ? '▸' : '▾' }}</span>
              <span class="adv-resource-level-tag">Level {{ lvl.level }}</span>
              <b>{{ lvl.name || `等级 ${lvl.level}` }}</b>
              <span class="adv-hint">共 {{ lvl.features.length }} 个特性</span>
            </button>
            <div class="adv-actions">
              <button
                v-if="commonFeaturesList.length"
                type="button"
                class="adv-btn ghost small"
                @click="addCommonFeatureRefToLevel(lvl)"
              >+ 引用通用特性</button>
              <button type="button" class="adv-btn primary small" @click="addFeatureToLevel(lvl)">+ 添加特性</button>
              <button type="button" class="adv-btn danger small" :disabled="draft.levels.length <= 1" @click="removeLevel(lIdx)">
                删除该等级
              </button>
            </div>
          </div>

          <template v-if="draft.type === 'skill' || !isCollapsed(lvl._key)">
            <template v-if="draft.type !== 'skill'">
              <div class="adv-form-grid five">
                <label class="adv-field">
                  <span>等级数 level *</span>
                  <input v-model.number="lvl.level" class="adv-input" type="number" min="1" :max="maxLevelCap" step="1" />
                </label>
                <label class="adv-field">
                  <span>等级名称 name</span>
                  <input v-model="lvl.name" class="adv-input" type="text" placeholder="如：魔术新手" />
                </label>
                <label class="adv-field">
                  <span>该级评级 rank</span>
                  <input v-model="lvl.rank" class="adv-input" type="text" list="editor-ranks" placeholder="D" />
                </label>
                <label class="adv-field">
                  <span>该级价格 price</span>
                  <input v-model="lvl.price" class="adv-input" type="text" placeholder="D+1000" />
                </label>
                <label class="adv-field">
                  <span>该级前提 prerequisite</span>
                  <input v-model="lvl.prerequisite" class="adv-input" type="text" placeholder="可选" />
                </label>
              </div>
              <label class="adv-field">
                <span>该级简介 summary（可选）</span>
                <input v-model="lvl.summary" class="adv-input" type="text" placeholder="该等级核心内容简述" />
              </label>
            </template>

            <!-- Features inside Level -->
            <div class="adv-editor-feature-list">
              <div v-if="!lvl.features.length" class="adv-hint">该等级暂无特性，点击「+ 添加特性」创建。</div>
              <div
                v-for="(feat, fIdx) in lvl.features"
                :key="feat._key"
                class="adv-editor-feature-card"
                :class="{ 'is-collapsed': isCollapsed(feat._key) }"
              >
                <div class="adv-editor-subhead">
                  <button
                    type="button"
                    class="adv-editor-collapse-btn"
                    :aria-expanded="!isCollapsed(feat._key)"
                    @click="toggleCollapsed(feat._key)"
                  >
                    <span class="adv-editor-chevron">{{ isCollapsed(feat._key) ? '▸' : '▾' }}</span>
                    <b v-if="feat.isRef">
                      特性 #{{ fIdx + 1 }}：[通用特性] {{ feat.name || findCommonFeature(feat.ref)?.name || feat.ref || '未选择' }}
                    </b>
                    <b v-else>特性 #{{ fIdx + 1 }}：{{ feat.name || feat.id || '未命名特性' }}（{{ feat.ops.length }} 个 Effect）</b>
                  </button>
                  <div class="adv-actions">
                    <button v-if="!feat.isRef" type="button" class="adv-btn ghost small" @click="addOpToFeature(feat, 'addBonus')">+ 添加 Effect (Op)</button>
                    <button type="button" class="adv-btn danger small" @click="removeFeatureFromLevel(lvl, fIdx)">删除特性</button>
                  </div>
                </div>

                <template v-if="!isCollapsed(feat._key)">
                  <!-- 通用特性引用模式 -->
                  <template v-if="feat.isRef">
                    <div class="adv-form-grid three">
                      <label class="adv-field">
                        <span>引用通用特性 ref *</span>
                        <select v-model="feat.ref" class="adv-input" @change="onFeatureRefChange(feat)">
                          <option v-for="cf in commonFeaturesList" :key="cf.id" :value="cf.id">
                            {{ cf.name }} ({{ cf.id }})
                          </option>
                        </select>
                      </label>
                      <label class="adv-field">
                        <span>覆写名称 name（留空用通用特性原名）</span>
                        <input v-model="feat.name" class="adv-input" type="text" :placeholder="findCommonFeature(feat.ref)?.name || '留空继承默认'" />
                      </label>
                      <label class="adv-field">
                        <span>自定义 id（留空自动生成 lv{{ lvl.level }}-{{ feat.ref }}）</span>
                        <input v-model="feat.id" class="adv-input" type="text" :placeholder="`lv${lvl.level}-${feat.ref || 'ref'}`" />
                      </label>
                    </div>

                    <div v-if="findCommonFeature(feat.ref)?.params?.length" class="adv-form-grid five">
                      <label
                        v-for="param in findCommonFeature(feat.ref).params"
                        :key="param.key"
                        class="adv-field"
                      >
                        <span>{{ param.label || param.key }}<template v-if="param.required"> *</template></span>
                        <select v-if="param.kind === 'attribute'" v-model="feat.params[param.key]" class="adv-input">
                          <option v-if="!param.required" value="">（无 / 不选）</option>
                          <option v-for="a in schema.attributes" :key="a.id" :value="a.id">{{ a.label }} ({{ a.id }})</option>
                        </select>
                        <select v-else-if="param.kind === 'skill'" v-model="feat.params[param.key]" class="adv-input">
                          <option v-if="!param.required" value="">（无 / 不选）</option>
                          <option v-for="s in schema.skills" :key="s.id" :value="s.id">{{ s.label }} ({{ s.id }})</option>
                        </select>
                        <select v-else-if="param.kind === 'slot'" v-model="feat.params[param.key]" class="adv-input">
                          <option value="inner">内在 (inner)</option>
                          <option value="practice">修行 (practice)</option>
                        </select>
                        <select v-else-if="param.kind === 'select'" v-model="feat.params[param.key]" class="adv-input">
                          <option v-if="!param.required" value="">（无）</option>
                          <option v-for="opt in (param.options || [])" :key="opt" :value="opt">{{ opt }}</option>
                        </select>
                        <input
                          v-else-if="param.kind === 'number'"
                          v-model.number="feat.params[param.key]"
                          class="adv-input"
                          type="number"
                          step="1"
                        />
                        <input
                          v-else
                          v-model="feat.params[param.key]"
                          class="adv-input"
                          type="text"
                        />
                      </label>
                    </div>

                    <div v-if="previewCommonRefDescription(feat)" class="adv-hint" style="padding:6px 10px;border-radius:6px;background:var(--overlay-soft);">
                      展开效果预览：{{ previewCommonRefDescription(feat) }}
                    </div>
                  </template>

                  <!-- 普通自定义特性模式 -->
                  <template v-else>
                  <div class="adv-form-grid three">
                    <label class="adv-field">
                      <span>特性唯一 id *</span>
                      <input v-model="feat.id" class="adv-input" type="text" placeholder="feature-id" />
                    </label>
                    <label class="adv-field">
                      <span>特性名称 name *</span>
                      <input v-model="feat.name" class="adv-input" type="text" placeholder="特性名" />
                    </label>
                    <label class="adv-field">
                      <span>触发条件 trigger（后端 triggerList）</span>
                      <div style="display:flex;gap:6px;align-items:center;">
                        <input v-model="feat.hasTrigger" type="checkbox" />
                        <select
                          v-model="feat.triggerCondition"
                          class="adv-input"
                          :disabled="!feat.hasTrigger"
                        >
                          <option v-for="tr in triggerOptions" :key="tr.id" :value="tr.id">
                            {{ tr.label }}
                          </option>
                        </select>
                      </div>
                      <small v-if="feat.hasTrigger && triggerDescription(feat.triggerCondition)" class="adv-hint">
                        {{ triggerDescription(feat.triggerCondition) }}
                      </small>
                    </label>
                  </div>

                  <label class="adv-field">
                    <span>特性效果描述 description（可选，将自动展示在角色卡「特性」页）</span>
                    <textarea
                      v-model="feat.description"
                      class="adv-input"
                      rows="2"
                      placeholder="例如：只要你意识清醒，可免疫自然情况下的摔落伤害。"
                    ></textarea>
                  </label>

                  <div v-if="!feat.ops.length" class="adv-hint">
                    暂未添加 Effect（ops: []，保存为纯描述性特性）；点击上方「+ 添加 Effect (Op)」可挂载效果。
                  </div>
                  <ResourceOpEditor
                    v-for="(op, opIdx) in feat.ops"
                    :key="op._key"
                    :op="op"
                    :index="opIdx"
                    :schema="schema"
                    :has-parent-trigger="feat.hasTrigger"
                    :nested="false"
                    @remove="removeOpFromFeature(feat, opIdx)"
                  />
                  </template>
                </template>
              </div>
            </div>
          </template>
        </div>
      </template>
    </section>

    <!-- 卡片三：Markdown 正文编辑与实时预览 -->
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>3. 说明正文（Markdown）</h2>
          <p class="adv-hint">填写资源规则原文、使用说明或背景故事，详情页将按 Markdown 富文本渲染。</p>
        </div>
        <div class="adv-actions">
          <button type="button" class="adv-btn ghost small" @click="insertProseTemplate">插入正文骨架</button>
          <button type="button" class="adv-btn ghost small" :class="{ active: proseTab === 'edit' }" @click="proseTab = 'edit'">仅编辑</button>
          <button type="button" class="adv-btn ghost small" :class="{ active: proseTab === 'split' }" @click="proseTab = 'split'">分栏预览</button>
          <button type="button" class="adv-btn ghost small" :class="{ active: proseTab === 'preview' }" @click="proseTab = 'preview'">仅预览</button>
        </div>
      </div>

      <div class="adv-editor-md-grid" :class="`mode-${proseTab}`">
        <textarea
          v-if="proseTab !== 'preview'"
          v-model="draft.prose"
          class="adv-input adv-editor-textarea"
          rows="12"
          placeholder="# 资源标题&#10;&#10;在这里编写 Markdown 说明正文…"
        ></textarea>
        <div v-if="proseTab !== 'edit'" class="adv-editor-md-preview">
          <div v-if="renderedProseHtml" class="adv-md-body" v-html="renderedProseHtml"></div>
          <p v-else class="adv-hint">（右侧实时 Markdown 渲染预览区）</p>
        </div>
      </div>
    </section>

    <!-- 卡片四：实时拼装预览 + 唯一发送保存入口 -->
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>4. 拼装结果预览（YAML + Markdown）</h2>
          <p class="adv-hint">
            点击发送后将提交结构化数据与正文，由后端严格校验并规范拼接写入 <code>{{ targetRelativePath }}</code>。
          </p>
        </div>
        <div class="adv-actions">
          <span v-if="copiedNotice" class="adv-hint">{{ copiedNotice }}</span>
          <label class="adv-editor-check">
            <input v-model="overwrite" type="checkbox" />
            <span>允许覆盖同名文件</span>
          </label>
          <button type="button" class="adv-btn ghost small" @click="copyCompiled">复制源码</button>
          <button type="button" class="adv-btn primary" :disabled="saving" @click="requestSaveConfirmation">
            {{ saving ? '写入中…' : '发送到后端保存' }}
          </button>
        </div>
      </div>
      <pre class="adv-editor-yaml-preview">{{ compiledMarkdown }}</pre>
    </section>
  </div>

  <!-- 弹窗一：新建资源选择大类（自动载入 sample{ResourceType}.md） -->
  <div v-if="newModalOpen" class="adv-editor-modal-backdrop" @click.self="newModalOpen = false">
    <div class="adv-editor-modal" role="dialog" aria-modal="true" aria-label="选择新建的资源大类">
      <div class="adv-panel-head">
        <div>
          <h3>选择要新建的资源大类</h3>
          <p class="adv-hint">选择后将自动读取 <code>resources/sample/sample&lt;ResourceType&gt;.md</code> 标准模板开始修改。</p>
        </div>
        <button type="button" class="adv-btn ghost small" :disabled="loadingTemplate" @click="newModalOpen = false">关闭</button>
      </div>
      <div class="adv-editor-type-grid">
        <button
          v-for="t in schema.resourceTypes"
          :key="t.value"
          type="button"
          class="adv-editor-type-tile"
          :disabled="loadingTemplate"
          @click="createFromTemplate(t.value)"
        >
          <strong>{{ t.label }}</strong>
          <code>{{ t.value }}</code>
          <span class="adv-hint">模板：sample{{ t.value[0].toUpperCase() }}{{ t.value.slice(1) }}.md</span>
        </button>
      </div>
    </div>
  </div>

  <!-- 弹窗二：发送保存前二次确认 -->
  <div v-if="confirmModalOpen" class="adv-editor-modal-backdrop" @click.self="confirmModalOpen = false">
    <div class="adv-editor-modal adv-editor-modal-sm" role="dialog" aria-modal="true" aria-label="确认发送到后端保存">
      <div class="adv-panel-head">
        <div>
          <h3>确认发送到后端保存？</h3>
          <p class="adv-hint">后端将校验并按规范拼接为 YAML + Markdown 文件写入磁盘。</p>
        </div>
      </div>
      <dl class="adv-editor-confirm-list">
        <div>
          <dt>写入模式</dt>
          <dd>{{ editTargetMode === 'sample' ? '编辑模板（写回 resources/sample/）' : '常规资源（按规范写入对应大类目录）' }}</dd>
        </div>
        <div>
          <dt>资源大类</dt>
          <dd>{{ currentTypeLabel }}</dd>
        </div>
        <div>
          <dt>资源 ID</dt>
          <dd><code>{{ draft.id.trim() }}</code></dd>
        </div>
        <div>
          <dt>资源名称</dt>
          <dd>{{ draft.name.trim() }}</dd>
        </div>
        <div>
          <dt>目标文件</dt>
          <dd><code>{{ targetRelativePath }}</code></dd>
        </div>
        <div>
          <dt>覆盖策略</dt>
          <dd>{{ overwrite ? '允许覆盖同名文件' : '仅新建（同名文件存在时拦截）' }}</dd>
        </div>
      </dl>
      <div class="adv-actions" style="justify-content:flex-end;margin-top:14px;">
        <button type="button" class="adv-btn ghost" @click="confirmModalOpen = false">取消</button>
        <button type="button" class="adv-btn primary" :disabled="saving" @click="confirmSaveToBackend">
          {{ saving ? '发送中…' : '确定发送' }}
        </button>
      </div>
    </div>
  </div>

  <!-- 弹窗三：Trigger / Op 速查字典（紧凑表格 + 实时搜索 + 分组筛选） -->
  <div v-if="catalogModalOpen" class="adv-editor-modal-backdrop" @click.self="catalogModalOpen = false">
    <div class="adv-editor-modal adv-editor-modal-lg" role="dialog" aria-modal="true" aria-label="Trigger 与 Op 速查字典">
      <div class="adv-panel-head">
        <div>
          <h3>Trigger / Op 已实现字典</h3>
          <p class="adv-hint">实时同步自后端 <code>/api/resources/schema</code>；点击 ID 可直接复制。</p>
        </div>
        <button type="button" class="adv-btn ghost small" @click="catalogModalOpen = false">关闭</button>
      </div>

      <div class="adv-catalog-toolbar">
        <div class="adv-catalog-tabs">
          <button
            type="button"
            class="adv-cat-btn"
            :class="{ active: catalogTab === 'triggers' }"
            @click="switchCatalogTab('triggers')"
          >
            Trigger 触发器
            <span class="adv-cat-count">{{ triggerOptions.length }}</span>
          </button>
          <button
            type="button"
            class="adv-cat-btn"
            :class="{ active: catalogTab === 'ops' }"
            @click="switchCatalogTab('ops')"
          >
            Op 操作
            <span class="adv-cat-count">{{ (schema.ops || []).length }}</span>
          </button>
        </div>

        <div class="adv-catalog-filters">
          <input
            v-model="catalogQuery"
            class="adv-input adv-catalog-search"
            type="search"
            :placeholder="catalogTab === 'triggers' ? '搜索 Trigger ID / 名称 / 说明…' : '搜索 Op ID / 名称 / 说明…'"
          />
          <select v-if="catalogTab === 'triggers'" v-model="catalogFilter" class="adv-input adv-catalog-select">
            <option value="all">全部分类</option>
            <option v-for="cat in triggerCategories" :key="cat.id" :value="cat.id">
              {{ cat.label }} ({{ triggerOptions.filter((t) => t.category === cat.id).length }})
            </option>
          </select>
          <select v-else v-model="catalogFilter" class="adv-input adv-catalog-select">
            <option value="all">全部阶段</option>
            <option value="calculation">静态数值 (calculation)</option>
            <option value="structural">结构授予 (structural)</option>
            <option value="runtime">战斗运行期 (runtime)</option>
          </select>
        </div>
      </div>

      <div class="adv-catalog-table-wrap">
        <table v-if="catalogTab === 'triggers'" class="adv-catalog-table">
          <thead>
            <tr>
              <th style="width:165px;">Trigger ID</th>
              <th style="width:105px;">分类</th>
              <th style="width:175px;">名称</th>
              <th style="width:140px;">适用范围</th>
              <th>触发时机说明</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!filteredCatalogTriggers.length">
              <td colspan="5" class="adv-catalog-empty">未匹配到符合条件的 Trigger</td>
            </tr>
            <tr v-for="tr in filteredCatalogTriggers" :key="tr.id">
              <td>
                <button
                  type="button"
                  class="adv-catalog-copy-id"
                  title="点击复制 Trigger ID"
                  @click="copyCatalogId(tr.id)"
                >
                  <code>{{ tr.id }}</code>
                  <span v-if="catalogCopiedId === tr.id" class="adv-catalog-copied">已复制</span>
                </button>
              </td>
              <td>
                <span class="adv-badge" :class="tr.category === 'lifecycle' || tr.category === 'condition' ? 'adv-badge-accent' : ''">
                  {{ triggerCategoryLabel(tr.category) }}
                </span>
              </td>
              <td>{{ tr.label }}</td>
              <td>
                <span
                  v-for="sc in (tr.scopes || [])"
                  :key="sc"
                  class="adv-badge"
                  style="margin-right:4px;"
                >
                  {{ TRIGGER_SCOPE_LABELS[sc] || sc }}
                </span>
              </td>
              <td class="adv-catalog-desc">{{ tr.description || '—' }}</td>
            </tr>
          </tbody>
        </table>

        <table v-else class="adv-catalog-table">
          <thead>
            <tr>
              <th style="width:195px;">Op ID</th>
              <th style="width:110px;">阶段</th>
              <th style="width:130px;">可用位置</th>
              <th>名称与说明</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!filteredCatalogOps.length">
              <td colspan="4" class="adv-catalog-empty">未匹配到符合条件的 Op</td>
            </tr>
            <tr v-for="item in filteredCatalogOps" :key="item.op">
              <td>
                <button
                  type="button"
                  class="adv-catalog-copy-id"
                  title="点击复制 Op ID"
                  @click="copyCatalogId(item.op)"
                >
                  <code>{{ item.op }}</code>
                  <span v-if="catalogCopiedId === item.op" class="adv-catalog-copied">已复制</span>
                </button>
              </td>
              <td>
                <span class="adv-badge" :class="item.phase === 'runtime' ? 'adv-badge-accent' : ''">
                  {{ OP_PHASE_LABELS[item.phase] || item.phase }}
                </span>
              </td>
              <td>
                <span v-if="item.allowInNested" class="adv-badge" style="margin-right:4px;">内嵌</span>
                <span v-if="item.allowInBuff" class="adv-badge">Buff</span>
                <span v-if="!item.allowInNested && !item.allowInBuff" class="adv-hint">仅顶层</span>
              </td>
              <td class="adv-catalog-desc">
                <strong>{{ item.label || item.op }}</strong>
                <div v-if="item.description" class="adv-hint" style="margin-top:2px;">{{ item.description }}</div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>
