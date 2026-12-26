<script setup>
import { computed } from 'vue';
import { ACTION_COST_LABELS, healthSummary, TURN_ACTION_LABELS } from '../js/room-utils.js';

const props = defineProps({
  result: { type: [Object, Array, String, Number, Boolean], default: null },
  label: { type: String, default: '行动结果' },
  defaultOpen: { type: Boolean, default: false },
});

const hasResult = computed(() => props.result !== null && props.result !== undefined);
const isAttack = computed(() => !!(
  props.result && typeof props.result === 'object' && Array.isArray(props.result.dice) && props.result.attack
));
const triggeredEffects = computed(() => (
  isAttack.value && Array.isArray(props.result.triggeredEffects) ? props.result.triggeredEffects : []
));

function describeTriggeredEffect(item) {
  if (!item || typeof item !== 'object') return '';
  if (item.skipped) return `未生效（${item.reason || '跳过'}）`;
  if (item.op === 'addBuff' && item.effect) {
    return `附加状态「${item.effect.name || item.effect.buffId}」至 ${item.effect.stacks} 层`;
  }
  if (item.op === 'removeBuff') {
    return item.removed ? '移除状态' : `减少状态至 ${item.effect?.stacks ?? 0} 层`;
  }
  if (item.op === 'restoreHealth' && item.restored) {
    const parts = ['b', 'l', 'a']
      .filter((k) => item.restored[k] > 0)
      .map((k) => `${k.toUpperCase()} 恢复 ${item.restored[k]}`);
    return parts.length ? parts.join('、') : '无可恢复损伤';
  }
  if (item.op === 'grantTempHealth') {
    return `临时生命 ${item.before ?? 0} → ${item.after ?? 0}`;
  }
  if (item.op === 'dealDamage') {
    return `固定伤害 ${item.amount ?? 0}${item.severity || 'L'}`;
  }
  return item.op || '';
}
const pretty = computed(() => {
  try {
    return JSON.stringify(props.result, null, 2);
  } catch (e) {
    return String(props.result);
  }
});

function healthParts(health) {
  const h = health || {};
  return [
    { key: 'intact', label: '完好', value: h.intact ?? 0 },
    { key: 'b', label: 'B 轻伤', value: h.b ?? 0 },
    { key: 'l', label: 'L 重伤', value: h.l ?? 0 },
    { key: 'a', label: 'A 恶化', value: h.a ?? 0 },
    { key: 'temp', label: '临时生命', value: h.temp ?? 0 },
  ];
}
</script>

<template>
  <div v-if="!hasResult" class="adv-result-empty">
    <span>尚无结算结果。执行攻击、休息、奖励结算或 OP 后，会在这里展示后端返回的完整 result。</span>
  </div>

  <template v-else>
    <div v-if="isAttack" class="adv-result-card adv-attack-result">
      <div class="adv-result-head">
        <div>
          <span class="adv-eyebrow">{{ label }}</span>
          <h3>{{ result.attack.name || result.attack.id }} <small>{{ result.attack.kind }}</small></h3>
        </div>
        <span class="adv-badge" :class="result.hit ? 'adv-badge-ok' : ''">
          {{ result.hit ? '命中' : '未命中' }}
        </span>
      </div>

      <div class="adv-result-grid">
        <div><span>攻击 DP</span><b>{{ result.attackDp }}</b></div>
        <div><span>目标护甲</span><b>{{ result.targetArmor }}</b></div>
        <div><span>最终 DP</span><b>{{ result.finalDp }}</b></div>
        <div><span>骰池成功</span><b>{{ result.rolledSuccesses }}</b></div>
        <div><span>附加成功生效</span><b>{{ result.extraSuccessApplied }}</b></div>
        <div><span>总成功数</span><b>{{ result.totalSuccesses }}</b></div>
        <div><span>伤害上限</span><b>{{ result.damageCap }}</b></div>
        <div><span>原始伤害</span><b>{{ result.rawDamage }}</b></div>
        <div><span>临时生命吸收</span><b>{{ result.absorbedByTemp }}</b></div>
        <div><span>溢出伤害单位</span><b>{{ result.overflowUnits }}</b></div>
        <div><span>距离 / 射程</span><b>{{ result.distanceCells }} / {{ result.rangeCells }} 格</b></div>
        <div><span>伤害类型 / 等级</span><b>{{ result.attack.damageType }} / {{ result.attack.severity }}</b></div>
        <div v-if="result.actionCost">
          <span>动作消耗</span>
          <b>
            {{ ACTION_COST_LABELS[result.actionCost] || result.actionCost }}
            <template v-if="result.convertedFrom">（由{{ TURN_ACTION_LABELS[result.convertedFrom] || result.convertedFrom }}转化）</template>
          </b>
        </div>
      </div>

      <div class="adv-dice-block">
        <div class="adv-dice-title">
          <span>骰子明细（d10，8–10 成功，10 爆炸）</span>
          <span>爆炸 {{ result.explosions }} 次</span>
        </div>
        <div class="adv-dice-list">
          <span
            v-for="(die, index) in result.dice"
            :key="index"
            class="adv-die"
            :class="{ success: die >= 8, explode: die === 10 }"
          >{{ die }}</span>
          <span v-if="!result.dice.length" class="adv-hint">没有可掷骰子</span>
        </div>
      </div>

      <div class="adv-health-compare">
        <div>
          <span class="adv-eyebrow">目标结算前 targetBefore</span>
          <div class="adv-health-line">{{ healthSummary(result.targetBefore) }}</div>
          <div class="adv-health-chips">
            <span v-for="part in healthParts(result.targetBefore)" :key="part.key" class="adv-health-chip">
              {{ part.label }} <b>{{ part.value }}</b>
            </span>
          </div>
        </div>
        <span class="adv-arrow">→</span>
        <div>
          <span class="adv-eyebrow">目标结算后 targetAfter</span>
          <div class="adv-health-line">{{ healthSummary(result.targetAfter) }}</div>
          <div class="adv-health-chips">
            <span v-for="part in healthParts(result.targetAfter)" :key="part.key" class="adv-health-chip">
              {{ part.label }} <b>{{ part.value }}</b>
            </span>
          </div>
        </div>
      </div>

      <div v-if="triggeredEffects.length" class="adv-triggered-effects">
        <span class="adv-eyebrow">攻击触发特性效果（{{ triggeredEffects.length }} 条）</span>
        <div v-for="(effect, index) in triggeredEffects" :key="index" class="adv-triggered-row">
          <b>{{ effect.featureName || effect.featureId || effect.op }}</b>
          <code>{{ effect.op }}</code>
          <span class="adv-badge">{{ effect.target === 'entity.self' ? '自身' : '目标' }}</span>
          <span>{{ describeTriggeredEffect(effect) }}</span>
        </div>
      </div>

      <div v-if="result.attackerAfter" class="adv-health-line">
        <span class="adv-eyebrow">攻击者结算后 attackerAfter：</span>
        {{ healthSummary(result.attackerAfter) }}
      </div>

      <div class="adv-result-flags">
        <span class="adv-badge" :class="result.targetDead ? 'adv-badge-danger' : ''">
          targetDead: {{ result.targetDead ? '是（死亡）' : '否' }}
        </span>
        <span class="adv-badge" :class="result.targetUnconscious ? 'adv-badge-warn' : ''">
          targetUnconscious: {{ result.targetUnconscious ? '是（昏厥）' : '否' }}
        </span>
        <span class="adv-hint">攻击者 {{ result.attackerId }} → 目标 {{ result.targetId }}</span>
      </div>

      <details class="adv-json-details" :open="defaultOpen">
        <summary>查看完整 result JSON</summary>
        <pre class="adv-json">{{ pretty }}</pre>
      </details>
    </div>

    <div v-else class="adv-result-card">
      <div class="adv-result-head">
        <div>
          <span class="adv-eyebrow">{{ label }}</span>
          <h3>结算结果</h3>
        </div>
      </div>
      <pre class="adv-json">{{ pretty }}</pre>
    </div>
  </template>
</template>
