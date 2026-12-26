<script setup>
// 编写资源（开发工具页）：从后端动态拉取 opList 与枚举字典，模块化构建 Level → Feature → Effect(Op)，
// 搭配 Markdown 正文编辑与实时预览，一键拼装为 YAML + Markdown 并保存到后端 resources/<type>/ 目录。
import { computed, onMounted, ref } from 'vue';
import { api } from '../js/backend-api.js';
import { renderMarkdownHtml } from '../js/rules.js';
import { friendlyError } from '../js/room-utils.js';
import {
  compileResourceMarkdown,
  createEmptyDraft,
  createEmptyFeature,
  createEmptyLevel,
  createEmptyOp,
  defaultLevelMaxForType,
  draftFromResourceDefinition,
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
  triggers: ['onAttack', 'onHit', 'onDamage', 'onDamaged', 'onTurnStart'],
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
  ],
  buffs: [],
  existingResources: [],
};

const schema = ref(FALLBACK_SCHEMA);
const schemaLoading = ref(false);
const schemaError = ref('');

const draft = ref(createEmptyDraft('bloodline'));
const overwrite = ref(false);
const loadTarget = ref('');
const proseTab = ref('split'); // 'edit' | 'split' | 'preview'
const saving = ref(false);
const saveError = ref('');
const saveNotice = ref('');
const copiedNotice = ref('');

const maxLevelCap = computed(() => {
  const found = (schema.value.resourceTypes || []).find((t) => t.value === draft.value.type);
  return found ? found.levelMax : defaultLevelMaxForType(draft.value.type);
});

const targetRelativePath = computed(() => {
  const rawName = (draft.value.filename || '').trim() || (draft.value.id || '').trim() || '<id>';
  const fname = rawName.endsWith('.md') ? rawName : `${rawName}.md`;
  return `resources/${draft.value.type}/${fname}`;
});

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
  if (draft.value.type === 'buff') {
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

function resetDraft() {
  draft.value = createEmptyDraft(draft.value.type || 'skill');
  overwrite.value = false;
  saveError.value = '';
  saveNotice.value = '';
}

async function loadExisting() {
  if (!loadTarget.value) return;
  const [type, id] = loadTarget.value.split(':');
  if (!id) return;
  saveError.value = '';
  saveNotice.value = '';
  try {
    let def;
    if (type === 'buff') {
      const res = await api.resources.getBuff(id);
      def = res && res.buff;
    } else {
      const res = await api.resources.get(id);
      def = res && res.resource;
    }
    if (def) {
      draft.value = draftFromResourceDefinition(def);
      overwrite.value = true;
      saveNotice.value = `已载入 ${def.name}（${def.id}），已自动勾选「允许覆盖同名文件」。`;
    }
  } catch (e) {
    saveError.value = `载入失败：${friendlyError(e)}`;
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
}

function removeFeatureFromLevel(level, idx) {
  level.features.splice(idx, 1);
}

function addOpToFeature(feature, opName = 'addBonus') {
  feature.ops.push(createEmptyOp(opName));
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

async function saveToBackend() {
  saveError.value = '';
  saveNotice.value = '';
  if (!draft.value.id.trim() || !draft.value.name.trim()) {
    saveError.value = '请先填写资源 id 与名称 name。';
    return;
  }
  saving.value = true;
  try {
    const res = await api.resources.author({
      markdown: compiledMarkdown.value,
      filename: draft.value.filename.trim() || undefined,
      overwrite: overwrite.value,
    });
    saveNotice.value = `保存成功！已写入 resources/${res.relativePath}（资源版本 ${res.version}），资源列表已即时刷新。`;
    await fetchSchema();
  } catch (e) {
    if (e && e.status === 409) {
      saveError.value = `文件已存在（${e.details?.relativePath || targetRelativePath.value}）。如需覆盖请勾选「允许覆盖同名文件」后重试。`;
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
      开发期模块化资源编写器：拉取后端 <code>opList</code> 与枚举字典，逐层构建 Level → Feature → Effect(Op) 与 Markdown 正文，直接拼装为 YAML+MD 并写入后端。
    </p>
  </header>

  <!-- 共享 datalist -->
  <datalist id="editor-triggers">
    <option v-for="t in schema.triggers" :key="t" :value="t" />
  </datalist>
  <datalist id="editor-buffs">
    <option v-for="b in schema.buffs" :key="b.id" :value="b.id">{{ b.name }}（{{ b.persistence }}）</option>
  </datalist>

  <div class="adv-editor-page">
    <p v-if="schemaError" class="adv-alert adv-alert-error">{{ schemaError }}</p>
    <p v-if="saveError" class="adv-alert adv-alert-error">{{ saveError }}</p>
    <p v-if="saveNotice" class="adv-alert adv-alert-info">{{ saveNotice }}</p>

    <!-- 顶部工具栏：载入已有 / 新建 / 文件路径 / 保存 -->
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>工作区与目标文件</h2>
          <p class="adv-hint">
            将写入 <code>{{ targetRelativePath }}</code>（开发工具接口 <code>POST /api/resources/author</code>，免鉴权）。
          </p>
        </div>
        <div class="adv-actions">
          <button type="button" class="adv-btn ghost small" :disabled="schemaLoading" @click="fetchSchema">
            {{ schemaLoading ? '刷新字典中…' : '刷新后端 opList' }}
          </button>
          <button type="button" class="adv-btn ghost small" @click="resetDraft">新建空白</button>
        </div>
      </div>

      <div class="adv-form-grid three">
        <label class="adv-field">
          <span>从已有资源载入编辑（可选）</span>
          <div style="display:flex;gap:6px;">
            <select v-model="loadTarget" class="adv-input">
              <option value="">选择已有资源 / Buff…</option>
              <option v-for="r in schema.existingResources" :key="`${r.type}:${r.id}`" :value="`${r.type}:${r.id}`">
                [{{ r.type }}] {{ r.name }} ({{ r.id }})
              </option>
            </select>
            <button type="button" class="adv-btn ghost small" :disabled="!loadTarget" @click="loadExisting">载入</button>
          </div>
        </label>
        <label class="adv-field">
          <span>保存文件名（可选，默认 &lt;id&gt;.md）</span>
          <input v-model="draft.filename" class="adv-input" type="text" placeholder="留空则使用 <id>.md" />
        </label>
        <div class="adv-field adv-field-end" style="display:flex;flex-direction:row;align-items:center;gap:12px;">
          <label class="adv-editor-check">
            <input v-model="overwrite" type="checkbox" />
            <span>允许覆盖同名文件</span>
          </label>
          <button type="button" class="adv-btn primary" :disabled="saving" @click="saveToBackend">
            {{ saving ? '写入中…' : '发送到后端保存' }}
          </button>
        </div>
      </div>
    </section>

    <!-- 卡片一：基础信息与展示元信息 -->
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>1. 资源基础信息与元信息</h2>
          <p class="adv-hint">决定所属目录（<code>type</code>）与列表/详情页展示字段。</p>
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
          <input v-model="draft.id" class="adv-input" type="text" placeholder="例如 bloodline-dragon" />
        </label>
        <label class="adv-field">
          <span>资源名称 name *</span>
          <input v-model="draft.name" class="adv-input" type="text" placeholder="例如 龙裔血统" />
        </label>
        <label v-if="draft.type !== 'buff'" class="adv-field">
          <span>等级上限 levelMax（1~{{ maxLevelCap }}）</span>
          <input v-model.number="draft.levelMax" class="adv-input" type="number" min="1" :max="maxLevelCap" step="1" />
        </label>
        <label v-else class="adv-field">
          <span>持久化策略 persistence</span>
          <select v-model="draft.persistence" class="adv-input">
            <option v-for="p in schema.buffPersistence" :key="p" :value="p">{{ p }}</option>
          </select>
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
      <div v-if="draft.type !== 'buff'" class="adv-form-grid four">
        <label class="adv-field">
          <span>本质 essence</span>
          <input v-model="draft.essence" class="adv-input" type="text" list="editor-essences" placeholder="科幻 / 魔幻 / 特异 / 通用" />
          <datalist id="editor-essences">
            <option v-for="e in schema.essences" :key="e" :value="e" />
          </datalist>
        </label>
        <label class="adv-field">
          <span>评级 rank</span>
          <input v-model="draft.rank" class="adv-input" type="text" list="editor-ranks" placeholder="D / D~C / 无支线" />
          <datalist id="editor-ranks">
            <option v-for="r in schema.ranks" :key="r" :value="r" />
          </datalist>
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

      <div class="adv-form-grid two">
        <label class="adv-field">
          <span>一句话简介 summary</span>
          <input v-model="draft.summary" class="adv-input" type="text" placeholder="用于资源目录列表和详情导语展示" />
        </label>
        <label class="adv-field">
          <span>标签 tags（逗号或空格分隔）</span>
          <input v-model="draft.tagsText" class="adv-input" type="text" placeholder="例如：塑能, 火焰, 远程" />
        </label>
      </div>
    </section>

    <!-- 卡片二：模块化层级构建（Levels → Features → Effects / Ops） -->
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>
            2. 模块化结构编写（{{ draft.type === 'buff' ? 'Features → Effect → Op' : 'Level → Feature → Effect → Op' }}）
          </h2>
          <p class="adv-hint">
            <template v-if="draft.type === 'buff'">
              直接为 Buff 添加特性与 Effect（允许 addBonus 与运行期 op，不可嵌套 grant* 结构类 op）。
            </template>
            <template v-else>
              可按等级逐层展开：在每个 Level 下创建任意数量的特性（Feature），再为每个特性添加多个 Effect 调用后端 op。
            </template>
          </p>
        </div>
        <button v-if="draft.type === 'buff'" type="button" class="adv-btn primary small" @click="addBuffFeature">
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

      <!-- Buff 模式：直接 Features -->
      <template v-if="draft.type === 'buff'">
        <div v-if="!draft.features.length" class="adv-state-box adv-empty">
          <strong>暂未配置特性（features: []）</strong>
          <span>可直接保存留空，或点击右上角「+ 添加特性」编写模块化 Effect-op。</span>
        </div>
        <div v-for="(feat, fIdx) in draft.features" :key="feat._key" class="adv-editor-feature-card">
          <div class="adv-editor-subhead">
            <b>特性 #{{ fIdx + 1 }}：{{ feat.name || feat.id }}</b>
            <div class="adv-actions">
              <button type="button" class="adv-btn ghost small" @click="addOpToFeature(feat, 'addBonus')">+ Effect (Op)</button>
              <button type="button" class="adv-btn danger small" @click="removeBuffFeature(fIdx)">删除特性</button>
            </div>
          </div>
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
              <span>触发条件 trigger（可选）</span>
              <div style="display:flex;gap:6px;align-items:center;">
                <input v-model="feat.hasTrigger" type="checkbox" />
                <input v-model="feat.triggerCondition" class="adv-input" type="text" list="editor-triggers" :disabled="!feat.hasTrigger" placeholder="onTurnStart" />
              </div>
            </label>
          </div>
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
        </div>
      </template>

      <!-- 普通资源模式：Levels → Features → Effects(Ops) -->
      <template v-else>
        <div v-if="!draft.levels.length" class="adv-state-box adv-empty">
          <strong>暂无等级</strong>
          <span>点击右上角「+ 添加等级」创建 Level 1。</span>
        </div>

        <div v-for="(lvl, lIdx) in draft.levels" :key="lvl._key" class="adv-editor-level-card">
          <div class="adv-editor-level-head">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="adv-resource-level-tag">Level {{ lvl.level }}</span>
              <b>{{ lvl.name || `等级 ${lvl.level}` }}</b>
              <span class="adv-hint">共 {{ lvl.features.length }} 个特性</span>
            </div>
            <div class="adv-actions">
              <button type="button" class="adv-btn primary small" @click="addFeatureToLevel(lvl)">+ 添加特性</button>
              <button type="button" class="adv-btn danger small" :disabled="draft.levels.length <= 1" @click="removeLevel(lIdx)">
                删除该等级
              </button>
            </div>
          </div>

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

          <!-- Features inside Level -->
          <div class="adv-editor-feature-list">
            <div v-if="!lvl.features.length" class="adv-hint">该等级暂无特性，点击「+ 添加特性」创建。</div>
            <div v-for="(feat, fIdx) in lvl.features" :key="feat._key" class="adv-editor-feature-card">
              <div class="adv-editor-subhead">
                <b>特性 #{{ fIdx + 1 }}：{{ feat.name || feat.id || '未命名特性' }}（{{ feat.ops.length }} 个 Effect）</b>
                <div class="adv-actions">
                  <button type="button" class="adv-btn ghost small" @click="addOpToFeature(feat, 'addBonus')">+ 添加 Effect (Op)</button>
                  <button type="button" class="adv-btn danger small" @click="removeFeatureFromLevel(lvl, fIdx)">删除特性</button>
                </div>
              </div>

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
                  <span>触发条件 trigger（可选）</span>
                  <div style="display:flex;gap:6px;align-items:center;">
                    <input v-model="feat.hasTrigger" type="checkbox" />
                    <input
                      v-model="feat.triggerCondition"
                      class="adv-input"
                      type="text"
                      list="editor-triggers"
                      :disabled="!feat.hasTrigger"
                      placeholder="onHit / onDamaged / onTurnStart"
                    />
                  </div>
                </label>
              </div>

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
            </div>
          </div>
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

    <!-- 卡片四：实时拼装出的 YAML+MD 源码与发送 -->
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>4. 拼装结果预览（YAML + Markdown）</h2>
          <p class="adv-hint">点击发送后将由后端严格校验 YAML front-matter 并直接写入 <code>{{ targetRelativePath }}</code>。</p>
        </div>
        <div class="adv-actions">
          <span v-if="copiedNotice" class="adv-hint">{{ copiedNotice }}</span>
          <button type="button" class="adv-btn ghost small" @click="copyCompiled">复制源码</button>
          <button type="button" class="adv-btn primary" :disabled="saving" @click="saveToBackend">
            {{ saving ? '写入中…' : '发送到后端保存' }}
          </button>
        </div>
      </div>
      <pre class="adv-editor-yaml-preview">{{ compiledMarkdown }}</pre>
    </section>
  </div>
</template>
