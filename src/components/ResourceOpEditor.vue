<script setup>
// 模块化 Effect → Op 编辑器组件：支持全部 9 种后端注册 op，并支持 grantAttack / grantSpell 内嵌特性递归编辑。
import { computed, reactive, ref } from 'vue';
import {
  buildAddBonusTarget,
  createEmptyFeature,
  createEmptyOp,
  groupTriggersByCategory,
  normalizeConditionTriggers,
  normalizeTriggerCategories,
  normalizeTriggerList,
} from '../js/resource-author.js';

defineOptions({ name: 'ResourceOpEditor' });

const props = defineProps({
  op: { type: Object, required: true },
  index: { type: Number, default: 0 },
  schema: { type: Object, required: true },
  hasParentTrigger: { type: Boolean, default: false },
  nested: { type: Boolean, default: false },
});

const emit = defineEmits(['remove']);

const availableOps = computed(() => {
  const list = Array.isArray(props.schema?.ops) ? props.schema.ops : [];
  if (!props.nested) return list;
  return list.filter((item) => item.allowInNested !== false && item.phase !== 'structural');
});

const currentOpMeta = computed(() => (
  availableOps.value.find((item) => item.op === props.op.op) || null
));

const triggerOptions = computed(() => normalizeTriggerList(props.schema));
const eventTriggerOptions = computed(() => triggerOptions.value.filter((tr) => tr.category !== 'condition'));
const triggerGroups = computed(() => groupTriggersByCategory(
  eventTriggerOptions.value,
  normalizeTriggerCategories(props.schema),
));
const conditionTriggerOptions = computed(() => normalizeConditionTriggers(props.schema));

function triggerDescription(conditionId) {
  const found = triggerOptions.value.find((item) => item.id === conditionId);
  return found?.description || '';
}

// addBonus Target 快捷构造器状态
const targetHelper = reactive({
  open: false,
  group: 'attrPool',
  attrId: 'strength',
  skillId: 'weaponry',
  derivedId: 'health',
  saveId: 'reflex',
  attackId: 'whiteblade',
  spellId: '',
  poolId: '',
  slot: 'inner',
});

const helperSlotOptions = computed(() => {
  const slots = props.schema?.slots || {};
  if (targetHelper.group === 'attrPool') return slots.poolBonus || ['inner', 'practice'];
  if (targetHelper.group === 'attrCheck') return slots.checkBonus6 || ['inner', 'practice', 'gear', 'perfect', 'morale', 'other'];
  if (targetHelper.group === 'skill') return slots.skillFields || ['base', 'inner', 'practice', 'gear', 'perfect', 'morale', 'other'];
  if (targetHelper.group === 'save') {
    return [...(slots.checkBonus6 || ['inner', 'practice', 'gear', 'perfect', 'morale', 'other']), ...(slots.extra6 || [])];
  }
  if (targetHelper.group === 'attackExtra' || targetHelper.group === 'spellExtra') {
    return slots.extra6 || ['extraInner', 'extraPractice', 'extraGear', 'extraPerfect', 'extraMorale', 'extraOther'];
  }
  if (targetHelper.group === 'defenseArmor') {
    return ['armor', 'innate', 'base', 'block', 'insight', 'other'];
  }
  return slots.bonus7 || ['feat', 'inner', 'practice', 'gear', 'perfect', 'morale', 'other'];
});

function applyTargetHelper() {
  if (!helperSlotOptions.value.includes(targetHelper.slot)) {
    targetHelper.slot = helperSlotOptions.value[0] || 'inner';
  }
  const built = buildAddBonusTarget({
    group: targetHelper.group,
    attrId: targetHelper.attrId,
    skillId: targetHelper.skillId,
    derivedId: targetHelper.derivedId,
    saveId: targetHelper.saveId,
    attackId: targetHelper.attackId,
    spellId: targetHelper.spellId,
    poolId: targetHelper.poolId,
    slot: targetHelper.slot,
  });
  if (built) props.op.target = built;
}

function addNestedFeature() {
  if (!Array.isArray(props.op.features)) props.op.features = [];
  const nextIndex = props.op.features.length + 1;
  const prefix = (props.op.op === 'grantSpell' ? props.op.spellId : props.op.attackId) || 'effect';
  props.op.features.push(createEmptyFeature(nextIndex, `${prefix}-f`));
}

function removeNestedFeature(idx) {
  props.op.features.splice(idx, 1);
}

const nestedCollapsed = ref({});

function isNestedCollapsed(key) {
  return Boolean(key && nestedCollapsed.value[key]);
}

function toggleNestedCollapsed(key) {
  if (!key) return;
  nestedCollapsed.value = {
    ...nestedCollapsed.value,
    [key]: !nestedCollapsed.value[key],
  };
}

function addNestedOp(feature) {
  feature.ops.push(createEmptyOp('addBuff'));
  if (feature._key) {
    nestedCollapsed.value = { ...nestedCollapsed.value, [feature._key]: false };
  }
}

function removeNestedOp(feature, idx) {
  feature.ops.splice(idx, 1);
}
</script>

<template>
  <div class="adv-editor-op-card">
    <div class="adv-editor-op-head">
      <div class="adv-editor-op-title">
        <span class="adv-badge">Effect #{{ index + 1 }}</span>
        <select v-model="op.op" class="adv-input adv-input-compact">
          <option v-for="item in availableOps" :key="item.op" :value="item.op">
            {{ item.label }} [{{ item.phase }}]
          </option>
        </select>
        <label v-if="hasParentTrigger" class="adv-editor-check">
          <input v-model="op.onTrigger" type="checkbox" />
          <span>onTrigger（随特性触发）</span>
        </label>
      </div>
      <button type="button" class="adv-btn danger small" @click="emit('remove')">删除 Effect</button>
    </div>

    <p v-if="currentOpMeta && currentOpMeta.description" class="adv-hint">{{ currentOpMeta.description }}</p>

    <!-- 1. addBonus -->
    <template v-if="op.op === 'addBonus'">
      <div class="adv-form-grid three">
        <label class="adv-field" style="grid-column: span 2;">
          <span>目标 target *</span>
          <div style="display:flex;gap:6px;">
            <input v-model="op.target" class="adv-input" type="text" placeholder="attribute.strength.poolBonus.inner" />
            <button type="button" class="adv-btn ghost small" @click="targetHelper.open = !targetHelper.open">
              {{ targetHelper.open ? '收起构造器' : '快捷构造' }}
            </button>
          </div>
        </label>
        <label class="adv-field">
          <span>数值来源</span>
          <select v-model="op.valueMode" class="adv-input">
            <option value="value">固定数值 value</option>
            <option value="formula">安全公式 formula</option>
          </select>
        </label>
      </div>

      <div v-if="targetHelper.open" class="adv-editor-helper">
        <div class="adv-form-grid four">
          <label class="adv-field">
            <span>目标类别</span>
            <select v-model="targetHelper.group" class="adv-input" @change="applyTargetHelper">
              <option value="attrPool">属性值加值 (poolBonus)</option>
              <option value="attrCheck">属性检定加值 (checkBonus)</option>
              <option value="attrBase">属性基础值 (base)</option>
              <option value="skill">技能加值 (skill)</option>
              <option value="derived">派生值加值 (derivedDetail)</option>
              <option value="save">豁免加值 (saves)</option>
              <option value="sensitive">敏感范围 (sensitive)</option>
              <option value="attackBonus">攻击 n 侧 (attack.bonuses)</option>
              <option value="attackExtra">攻击 m 侧 (extraSuccess)</option>
              <option value="spellBonus">法术 n 侧 (spell.bonuses)</option>
              <option value="spellExtra">法术 m 侧 (extraSuccess)</option>
              <option value="energyPool">能量池加值 (energyPool)</option>
              <option value="defenseArmor">护甲加值 (defense.armor)</option>
            </select>
          </label>

          <label v-if="['attrPool', 'attrCheck', 'attrBase'].includes(targetHelper.group)" class="adv-field">
            <span>属性</span>
            <select v-model="targetHelper.attrId" class="adv-input" @change="applyTargetHelper">
              <option v-for="attr in schema.attributes" :key="attr.id" :value="attr.id">
                {{ attr.label }} ({{ attr.id }})
              </option>
            </select>
          </label>

          <label v-if="targetHelper.group === 'skill'" class="adv-field">
            <span>技能</span>
            <select v-model="targetHelper.skillId" class="adv-input" @change="applyTargetHelper">
              <option v-for="sk in schema.skills" :key="sk.id" :value="sk.id">
                {{ sk.label }} ({{ sk.id }})
              </option>
            </select>
          </label>

          <label v-if="targetHelper.group === 'derived'" class="adv-field">
            <span>派生项</span>
            <select v-model="targetHelper.derivedId" class="adv-input" @change="applyTargetHelper">
              <option value="health">生命 (health)</option>
              <option value="willpower">意志力 (willpower)</option>
              <option value="initiative">先攻 (initiative)</option>
              <option value="movement">移动力 (movement)</option>
            </select>
          </label>

          <label v-if="targetHelper.group === 'save'" class="adv-field">
            <span>豁免</span>
            <select v-model="targetHelper.saveId" class="adv-input" @change="applyTargetHelper">
              <option value="reflex">反射 (reflex)</option>
              <option value="will">意志 (will)</option>
              <option value="fortitude">强韧 (fortitude)</option>
            </select>
          </label>

          <label v-if="['attackBonus', 'attackExtra'].includes(targetHelper.group)" class="adv-field">
            <span>攻击 ID</span>
            <input
              v-model="targetHelper.attackId"
              class="adv-input"
              type="text"
              list="editor-base-attacks"
              placeholder="whiteblade 或完整 id"
              @input="applyTargetHelper"
            />
            <datalist id="editor-base-attacks">
              <option v-for="atk in schema.baseAttacks" :key="atk.id" :value="atk.id">{{ atk.label }}</option>
            </datalist>
          </label>

          <label v-if="['spellBonus', 'spellExtra'].includes(targetHelper.group)" class="adv-field">
            <span>法术完整 ID</span>
            <input v-model="targetHelper.spellId" class="adv-input" type="text" placeholder="resId.featId.spellId" @input="applyTargetHelper" />
          </label>

          <label v-if="targetHelper.group === 'energyPool'" class="adv-field">
            <span>能量池完整 ID</span>
            <input v-model="targetHelper.poolId" class="adv-input" type="text" placeholder="resId.featId.poolId" @input="applyTargetHelper" />
          </label>

          <label v-if="targetHelper.group !== 'attrBase'" class="adv-field">
            <span>槽位 slot</span>
            <select v-model="targetHelper.slot" class="adv-input" @change="applyTargetHelper">
              <option v-for="slot in helperSlotOptions" :key="slot" :value="slot">{{ slot }}</option>
            </select>
          </label>

          <div class="adv-field adv-field-end">
            <button type="button" class="adv-btn primary small" @click="applyTargetHelper">填入 target</button>
          </div>
        </div>
      </div>

      <div class="adv-form-grid two">
        <label v-if="op.valueMode === 'value'" class="adv-field">
          <span>固定数值 value *</span>
          <input v-model.number="op.value" class="adv-input" type="number" step="1" />
        </label>
        <label v-else class="adv-field">
          <span>白名单公式 formula *</span>
          <input v-model="op.formula" class="adv-input" type="text" placeholder="例如：level * 2 + attr.intelligence.pool / 2" />
        </label>
      </div>
    </template>

    <!-- 2. grantAttack -->
    <template v-else-if="op.op === 'grantAttack'">
      <div class="adv-form-grid four">
        <label class="adv-field">
          <span>attackId *</span>
          <input v-model="op.attackId" class="adv-input" type="text" placeholder="flame-slash" />
        </label>
        <label class="adv-field">
          <span>攻击名称 name *</span>
          <input v-model="op.name" class="adv-input" type="text" placeholder="烈焰斩" />
        </label>
        <label class="adv-field">
          <span>attackType *</span>
          <select v-model="op.attackType" class="adv-input">
            <option v-for="t in schema.attackTypes" :key="t" :value="t">{{ t }}</option>
          </select>
        </label>
        <label class="adv-field">
          <span>可用条件 availableWhen *</span>
          <input v-model="op.availableWhen" class="adv-input" type="text" placeholder="motion" />
        </label>
      </div>

      <div class="adv-form-grid four">
        <label class="adv-field">
          <span>主属性 attr *</span>
          <select v-model="op.attr" class="adv-input">
            <option v-for="a in schema.attributes" :key="a.id" :value="a.id">{{ a.label }} ({{ a.id }})</option>
          </select>
        </label>
        <label class="adv-field">
          <span>技能 skill *</span>
          <select v-model="op.skill" class="adv-input">
            <option v-for="s in schema.skills" :key="s.id" :value="s.id">{{ s.label }} ({{ s.id }})</option>
          </select>
        </label>
        <label class="adv-field">
          <span>射程 rangeCells</span>
          <input v-model.number="op.rangeCells" class="adv-input" type="number" min="1" step="1" />
        </label>
        <label class="adv-field">
          <span>范围半径 aoeRadius（0=单体）</span>
          <input v-model.number="op.aoeRadius" class="adv-input" type="number" min="0" step="1" placeholder="0 表示单体目标" />
        </label>
        <label class="adv-field">
          <span>伤害类型 damageType</span>
          <input v-model="op.damageType" class="adv-input" type="text" list="editor-damage-types" placeholder="physical" />
          <datalist id="editor-damage-types">
            <option v-for="dt in schema.damageTypes" :key="dt" :value="dt" />
          </datalist>
        </label>
      </div>

      <div class="adv-form-grid four">
        <label class="adv-field">
          <span>伤害等级 severity</span>
          <select v-model="op.severity" class="adv-input">
            <option v-for="s in schema.damageSeverities" :key="s" :value="s">{{ s }}</option>
          </select>
        </label>
        <label class="adv-field">
          <span>动作消耗 actionCost</span>
          <select v-model="op.actionCost" class="adv-input">
            <option v-for="c in schema.actionCosts" :key="c" :value="c">{{ c }}</option>
          </select>
        </label>
        <label class="adv-field">
          <span>目标阵营 targetScope</span>
          <select v-model="op.targetScope" class="adv-input">
            <option v-for="sc in schema.targetScopes" :key="sc" :value="sc">{{ sc }}</option>
          </select>
        </label>
        <label class="adv-field">
          <span>伤害上限 maxDamage</span>
          <select v-model="op.maxDamageMode" class="adv-input">
            <option value="default">default（按规则自动解析）</option>
            <option value="fixed">固定非负整数</option>
            <option value="formula">白名单公式</option>
            <option value="null">null（不截断）</option>
          </select>
        </label>
      </div>

      <div class="adv-form-grid three">
        <label v-if="op.maxDamageMode === 'fixed'" class="adv-field">
          <span>固定伤害上限</span>
          <input v-model.number="op.maxDamageFixed" class="adv-input" type="number" min="0" step="1" />
        </label>
        <label v-if="op.maxDamageMode === 'formula'" class="adv-field">
          <span>伤害上限公式</span>
          <input v-model="op.maxDamageFormula" class="adv-input" type="text" placeholder="attr.strength.pool + level * 2" />
        </label>
        <label v-if="['semi', 'full', 'bow'].includes(op.attackType)" class="adv-field">
          <span>弹药伤害 ammoDamage</span>
          <input v-model.number="op.ammoDamage" class="adv-input" type="number" min="0" step="1" />
        </label>
        <label class="adv-field" style="grid-column: span 2;">
          <span>说明 note</span>
          <input v-model="op.note" class="adv-input" type="text" placeholder="攻击说明（可选）" />
        </label>
      </div>

      <!-- 内嵌攻击特性 -->
      <div class="adv-editor-nested-box">
        <div class="adv-editor-subhead">
          <b>攻击附加特性（features[]：{{ (op.features || []).length }}）</b>
          <button type="button" class="adv-btn ghost small" @click="addNestedFeature">+ 添加攻击特性</button>
        </div>
        <div
          v-for="(nf, nIdx) in op.features"
          :key="nf._key"
          class="adv-editor-nested-feature"
          :class="{ 'is-collapsed': isNestedCollapsed(nf._key) }"
        >
          <div class="adv-editor-subhead">
            <button
              type="button"
              class="adv-editor-collapse-btn"
              :aria-expanded="!isNestedCollapsed(nf._key)"
              @click="toggleNestedCollapsed(nf._key)"
            >
              <span class="adv-editor-chevron">{{ isNestedCollapsed(nf._key) ? '▸' : '▾' }}</span>
              <b>内嵌特性 #{{ nIdx + 1 }}：{{ nf.name || nf.id || '未命名特性' }}（{{ (nf.ops || []).length }} 个 Effect）</b>
            </button>
            <div class="adv-actions">
              <button type="button" class="adv-btn ghost small" @click="addNestedOp(nf)">+ Effect</button>
              <button type="button" class="adv-btn danger small" @click="removeNestedFeature(nIdx)">删特性</button>
            </div>
          </div>
          <template v-if="!isNestedCollapsed(nf._key)">
            <div class="adv-form-grid three">
              <label class="adv-field">
                <span>特性 id *</span>
                <input v-model="nf.id" class="adv-input" type="text" />
              </label>
              <label class="adv-field">
                <span>特性名称 *</span>
                <input v-model="nf.name" class="adv-input" type="text" />
              </label>
              <label class="adv-field">
                <span>触发时机 (triggerList)</span>
                <div style="display:flex;gap:6px;align-items:center;">
                  <input v-model="nf.hasTrigger" type="checkbox" />
                  <select
                    v-model="nf.triggerCondition"
                    class="adv-input"
                    :disabled="!nf.hasTrigger"
                  >
                    <optgroup v-for="grp in triggerGroups" :key="grp.id" :label="grp.label">
                      <option v-for="tr in grp.items" :key="tr.id" :value="tr.id">
                        {{ tr.label }}
                      </option>
                    </optgroup>
                  </select>
                </div>
                <small v-if="nf.hasTrigger && triggerDescription(nf.triggerCondition)" class="adv-hint">
                  {{ triggerDescription(nf.triggerCondition) }}
                </small>
              </label>
            </div>
            <label class="adv-field">
              <span>特性效果描述 description（可选）</span>
              <textarea
                v-model="nf.description"
                class="adv-input"
                rows="2"
                placeholder="填写该内嵌特性的规则/效果文本描述"
              ></textarea>
            </label>
            <ResourceOpEditor
              v-for="(nop, nopIdx) in nf.ops"
              :key="nop._key"
              :op="nop"
              :index="nopIdx"
              :schema="schema"
              :has-parent-trigger="nf.hasTrigger"
              :nested="true"
              @remove="removeNestedOp(nf, nopIdx)"
            />
          </template>
        </div>
      </div>
    </template>

    <!-- 3. grantSpell -->
    <template v-else-if="op.op === 'grantSpell'">
      <div class="adv-form-grid four">
        <label class="adv-field">
          <span>spellId *</span>
          <input v-model="op.spellId" class="adv-input" type="text" placeholder="fireball" />
        </label>
        <label class="adv-field">
          <span>法术名称 name *</span>
          <input v-model="op.name" class="adv-input" type="text" placeholder="火球术" />
        </label>
        <label class="adv-field">
          <span>法术专业 spellType *</span>
          <input v-model="op.spellType" class="adv-input" type="text" placeholder="塑能" />
        </label>
        <label class="adv-field">
          <span>施法条件 availableWhen *</span>
          <input v-model="op.availableWhen" class="adv-input" type="text" placeholder="speak/motion" />
        </label>
      </div>

      <div class="adv-form-grid four">
        <label class="adv-field">
          <span>威力 potency</span>
          <input v-model.number="op.potency" class="adv-input" type="number" min="0" step="1" />
        </label>
        <label class="adv-field">
          <span>耗能 cost</span>
          <input v-model.number="op.cost" class="adv-input" type="number" min="0" step="1" />
        </label>
        <label class="adv-field">
          <span>绑定能量池 energyPoolId</span>
          <input v-model="op.energyPoolId" class="adv-input" type="text" placeholder="magic（默认魔力池）" />
        </label>
        <label class="adv-field">
          <span>射程 rangeCells</span>
          <input v-model.number="op.rangeCells" class="adv-input" type="number" min="1" step="1" />
        </label>
        <label class="adv-field">
          <span>范围半径 aoeRadius（0=单体）</span>
          <input v-model.number="op.aoeRadius" class="adv-input" type="number" min="0" step="1" placeholder="0 表示单体目标" />
        </label>
      </div>

      <div class="adv-form-grid four">
        <label class="adv-field">
          <span>伤害类型 damageType</span>
          <input v-model="op.damageType" class="adv-input" type="text" list="editor-damage-types" placeholder="energy" />
        </label>
        <label class="adv-field">
          <span>伤害等级 severity</span>
          <select v-model="op.severity" class="adv-input">
            <option v-for="s in schema.damageSeverities" :key="s" :value="s">{{ s }}</option>
          </select>
        </label>
        <label class="adv-field">
          <span>动作消耗 actionCost</span>
          <select v-model="op.actionCost" class="adv-input">
            <option v-for="c in schema.actionCosts" :key="c" :value="c">{{ c }}</option>
          </select>
        </label>
        <label class="adv-field">
          <span>目标阵营 targetScope</span>
          <select v-model="op.targetScope" class="adv-input">
            <option v-for="sc in schema.targetScopes" :key="sc" :value="sc">{{ sc }}</option>
          </select>
        </label>
      </div>

      <div class="adv-form-grid three">
        <label class="adv-field">
          <span>伤害上限 maxDamage</span>
          <select v-model="op.maxDamageMode" class="adv-input">
            <option value="default">default（默认）</option>
            <option value="fixed">固定非负整数</option>
            <option value="formula">公式（支持 PV）</option>
            <option value="null">null（不截断）</option>
          </select>
        </label>
        <label v-if="op.maxDamageMode === 'fixed'" class="adv-field">
          <span>固定上限</span>
          <input v-model.number="op.maxDamageFixed" class="adv-input" type="number" min="0" step="1" />
        </label>
        <label v-if="op.maxDamageMode === 'formula'" class="adv-field">
          <span>上限公式</span>
          <input v-model="op.maxDamageFormula" class="adv-input" type="text" placeholder="PV * 2" />
        </label>
        <label class="adv-field">
          <span>说明 note</span>
          <input v-model="op.note" class="adv-input" type="text" placeholder="法术效果简介（可选）" />
        </label>
      </div>

      <div class="adv-editor-nested-box">
        <div class="adv-editor-subhead">
          <b>法术附加特性（features[]：{{ (op.features || []).length }}）</b>
          <button type="button" class="adv-btn ghost small" @click="addNestedFeature">+ 添加法术特性</button>
        </div>
        <div
          v-for="(nf, nIdx) in op.features"
          :key="nf._key"
          class="adv-editor-nested-feature"
          :class="{ 'is-collapsed': isNestedCollapsed(nf._key) }"
        >
          <div class="adv-editor-subhead">
            <button
              type="button"
              class="adv-editor-collapse-btn"
              :aria-expanded="!isNestedCollapsed(nf._key)"
              @click="toggleNestedCollapsed(nf._key)"
            >
              <span class="adv-editor-chevron">{{ isNestedCollapsed(nf._key) ? '▸' : '▾' }}</span>
              <b>内嵌特性 #{{ nIdx + 1 }}：{{ nf.name || nf.id || '未命名特性' }}（{{ (nf.ops || []).length }} 个 Effect）</b>
            </button>
            <div class="adv-actions">
              <button type="button" class="adv-btn ghost small" @click="addNestedOp(nf)">+ Effect</button>
              <button type="button" class="adv-btn danger small" @click="removeNestedFeature(nIdx)">删特性</button>
            </div>
          </div>
          <template v-if="!isNestedCollapsed(nf._key)">
            <div class="adv-form-grid three">
              <label class="adv-field">
                <span>特性 id *</span>
                <input v-model="nf.id" class="adv-input" type="text" />
              </label>
              <label class="adv-field">
                <span>特性名称 *</span>
                <input v-model="nf.name" class="adv-input" type="text" />
              </label>
              <label class="adv-field">
                <span>触发时机 (triggerList)</span>
                <div style="display:flex;gap:6px;align-items:center;">
                  <input v-model="nf.hasTrigger" type="checkbox" />
                  <select
                    v-model="nf.triggerCondition"
                    class="adv-input"
                    :disabled="!nf.hasTrigger"
                  >
                    <optgroup v-for="grp in triggerGroups" :key="grp.id" :label="grp.label">
                      <option v-for="tr in grp.items" :key="tr.id" :value="tr.id">
                        {{ tr.label }}
                      </option>
                    </optgroup>
                  </select>
                </div>
                <small v-if="nf.hasTrigger && triggerDescription(nf.triggerCondition)" class="adv-hint">
                  {{ triggerDescription(nf.triggerCondition) }}
                </small>
              </label>
            </div>
            <label class="adv-field">
              <span>特性效果描述 description（可选）</span>
              <textarea
                v-model="nf.description"
                class="adv-input"
                rows="2"
                placeholder="填写该内嵌特性的规则/效果文本描述"
              ></textarea>
            </label>
            <ResourceOpEditor
              v-for="(nop, nopIdx) in nf.ops"
              :key="nop._key"
              :op="nop"
              :index="nopIdx"
              :schema="schema"
              :has-parent-trigger="nf.hasTrigger"
              :nested="true"
              @remove="removeNestedOp(nf, nopIdx)"
            />
          </template>
        </div>
      </div>
    </template>

    <!-- 4. grantEnergyPool -->
    <template v-else-if="op.op === 'grantEnergyPool'">
      <div class="adv-form-grid four">
        <label class="adv-field">
          <span>energyPoolId *</span>
          <input v-model="op.energyPoolId" class="adv-input" type="text" placeholder="mana" />
        </label>
        <label class="adv-field">
          <span>能量池名称 *</span>
          <input v-model="op.energyPool.name" class="adv-input" type="text" placeholder="魔力" />
        </label>
        <label class="adv-field">
          <span>主属性 attr1</span>
          <select v-model="op.energyPool.attr1" class="adv-input">
            <option v-for="a in schema.attributes" :key="a.id" :value="a.id">{{ a.label }} ({{ a.id }})</option>
          </select>
        </label>
        <label class="adv-field">
          <span>副属性 attr2（可选）</span>
          <select v-model="op.energyPool.attr2" class="adv-input">
            <option value="">无</option>
            <option v-for="a in schema.attributes" :key="a.id" :value="a.id">{{ a.label }} ({{ a.id }})</option>
          </select>
        </label>
      </div>
      <label class="adv-field">
        <span>恢复方式 recovery</span>
        <input v-model="op.energyPool.recovery" class="adv-input" type="text" placeholder="长休自动回满…" />
      </label>
    </template>

    <!-- 5. addBuff -->
    <template v-else-if="op.op === 'addBuff'">
      <div class="adv-form-grid five">
        <label class="adv-field">
          <span>目标 target</span>
          <select v-model="op.opTarget" class="adv-input">
            <option v-for="t in schema.opTargets" :key="t" :value="t">{{ t }}</option>
          </select>
        </label>
        <label class="adv-field">
          <span>buffId *</span>
          <input v-model="op.buffId" class="adv-input" type="text" list="editor-buffs" placeholder="sampleBuff" />
        </label>
        <label class="adv-field">
          <span>显示名 name</span>
          <input v-model="op.buffName" class="adv-input" type="text" placeholder="默认同 buffId" />
        </label>
        <label class="adv-field">
          <span>层数 value</span>
          <input v-model.number="op.stacks" class="adv-input" type="number" min="1" step="1" />
        </label>
        <label class="adv-field">
          <span>上限 maxStacks</span>
          <input v-model="op.maxStacks" class="adv-input" type="number" min="1" step="1" placeholder="不限" />
        </label>
      </div>
    </template>

    <!-- 6. removeBuff -->
    <template v-else-if="op.op === 'removeBuff'">
      <div class="adv-form-grid four">
        <label class="adv-field">
          <span>目标 target</span>
          <select v-model="op.opTarget" class="adv-input">
            <option v-for="t in schema.opTargets" :key="t" :value="t">{{ t }}</option>
          </select>
        </label>
        <label class="adv-field">
          <span>buffId *</span>
          <input v-model="op.buffId" class="adv-input" type="text" list="editor-buffs" placeholder="sampleBuff" />
        </label>
        <label class="adv-field adv-field-end">
          <label class="adv-editor-check">
            <input v-model="op.removeAll" type="checkbox" />
            <span>移除整条</span>
          </label>
        </label>
        <label v-if="!op.removeAll" class="adv-field">
          <span>移除层数 value</span>
          <input v-model.number="op.stacks" class="adv-input" type="number" min="1" step="1" />
        </label>
      </div>
    </template>

    <!-- 7. restoreHealth -->
    <template v-else-if="op.op === 'restoreHealth'">
      <div class="adv-form-grid four">
        <label class="adv-field">
          <span>目标 target</span>
          <select v-model="op.opTarget" class="adv-input">
            <option v-for="t in schema.opTargets" :key="t" :value="t">{{ t }}</option>
          </select>
        </label>
        <label class="adv-field">
          <span>恢复 B（冲击）</span>
          <input v-model.number="op.b" class="adv-input" type="number" min="0" step="1" />
        </label>
        <label class="adv-field">
          <span>恢复 L（严重）</span>
          <input v-model.number="op.l" class="adv-input" type="number" min="0" step="1" />
        </label>
        <label class="adv-field">
          <span>恢复 A（恶性）</span>
          <input v-model.number="op.a" class="adv-input" type="number" min="0" step="1" />
        </label>
      </div>
    </template>

    <!-- 8. grantTempHealth -->
    <template v-else-if="op.op === 'grantTempHealth'">
      <div class="adv-form-grid two">
        <label class="adv-field">
          <span>目标 target</span>
          <select v-model="op.opTarget" class="adv-input">
            <option v-for="t in schema.opTargets" :key="t" :value="t">{{ t }}</option>
          </select>
        </label>
        <label class="adv-field">
          <span>临时生命 value *</span>
          <input v-model.number="op.tempHealth" class="adv-input" type="number" min="1" step="1" />
        </label>
      </div>
    </template>

    <!-- 9. dealDamage -->
    <template v-else-if="op.op === 'dealDamage'">
      <div class="adv-form-grid three">
        <label class="adv-field">
          <span>目标 target</span>
          <select v-model="op.opTarget" class="adv-input">
            <option v-for="t in schema.opTargets" :key="t" :value="t">{{ t }}</option>
          </select>
        </label>
        <label class="adv-field">
          <span>固定伤害 amount *</span>
          <input v-model.number="op.amount" class="adv-input" type="number" min="1" step="1" />
        </label>
        <label class="adv-field">
          <span>伤害等级 severity</span>
          <select v-model="op.severity" class="adv-input">
            <option v-for="s in schema.damageSeverities" :key="s" :value="s">{{ s }}</option>
          </select>
        </label>
      </div>
    </template>

    <!-- 10. checkTrigger（调用状态条件型 Trigger） -->
    <template v-else-if="op.op === 'checkTrigger'">
      <div class="adv-form-grid three">
        <label class="adv-field">
          <span>调用的条件 Trigger *</span>
          <select v-model="op.trigger" class="adv-input">
            <option v-for="ctr in conditionTriggerOptions" :key="ctr.id" :value="ctr.id">
              {{ ctr.label }}
            </option>
          </select>
        </label>
        <label class="adv-field">
          <span>校验目标 target</span>
          <select v-model="op.opTarget" class="adv-input">
            <option v-for="t in schema.opTargets" :key="t" :value="t">{{ t }}</option>
          </select>
        </label>
        <label class="adv-field adv-field-end">
          <label class="adv-editor-check">
            <input v-model="op.negate" type="checkbox" />
            <span>取反 negate（不满足该条件时通过）</span>
          </label>
        </label>
      </div>

      <div
        v-if="op.trigger === 'isEnergyPoolEmpty' || op.trigger === 'isEnergyPoolFull'"
        class="adv-form-grid two"
      >
        <label class="adv-field">
          <span>能量池 ID energyPoolId *</span>
          <input v-model="op.energyPoolId" class="adv-input" type="text" placeholder="magic / mana" />
        </label>
        <div class="adv-field adv-field-end">
          <span class="adv-hint">{{ triggerDescription(op.trigger) }}</span>
        </div>
      </div>

      <div v-else-if="op.trigger === 'isHealthBelow'" class="adv-form-grid two">
        <label class="adv-field">
          <span>完好生命阈值 percent (0~100%) *</span>
          <input v-model.number="op.percent" class="adv-input" type="number" min="0" max="100" step="1" />
        </label>
        <div class="adv-field adv-field-end">
          <span class="adv-hint">{{ triggerDescription(op.trigger) }}</span>
        </div>
      </div>

      <div v-else-if="op.trigger === 'hasBuff'" class="adv-form-grid two">
        <label class="adv-field">
          <span>状态 ID buffId *</span>
          <input v-model="op.buffId" class="adv-input" type="text" list="editor-buffs" placeholder="burning" />
        </label>
        <label class="adv-field">
          <span>最少层数 minStacks</span>
          <input v-model.number="op.minStacks" class="adv-input" type="number" min="1" step="1" />
        </label>
      </div>

      <div v-else class="adv-hint" style="margin-top:4px;">
        {{ triggerDescription(op.trigger) }}
      </div>
    </template>
  </div>
</template>
