<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { api } from '../js/backend-api.js';
import { backend, mutateRoom, roomState } from '../js/room-store.js';
import {
  chebyshevDistance,
  OP_OPTIONS,
  toInteger,
} from '../js/room-utils.js';

const current = computed(() => roomState.current);
const room = computed(() => current.value && current.value.room);
const isOwner = computed(() => !!(
  current.value && backend.user && room.value && room.value.ownerUserId === backend.user.id
));
const active = computed(() => (current.value ? current.value.activeEncounter : null));
const combatants = computed(() => (
  active.value && Array.isArray(active.value.combatants) ? active.value.combatants : []
));
const actorById = computed(() => Object.fromEntries(
  (Array.isArray(current.value?.actors) ? current.value.actors : []).map((actor) => [actor.id, actor]),
));

const localError = ref('');
const form = reactive({
  op: 'addBuff',
  actorId: '',
  targetActorId: '',
  range: 1,
  buffId: '',
  name: '',
  stacks: 1,
  maxStacks: '',
  note: '',
  b: 0,
  l: 0,
  a: 0,
  value: 1,
  amount: 1,
  severity: 'L',
});

const casterCombatants = computed(() => combatants.value.filter((item) => {
  if (isOwner.value) return true;
  const actor = actorById.value[item.actorId];
  return !!(actor && backend.user && actor.controllerUserId === backend.user.id);
}));
const actorCombatant = computed(() => combatants.value.find((c) => c.actorId === form.actorId) || null);
const targetCombatant = computed(() => combatants.value.find((c) => c.actorId === form.targetActorId) || null);
const distance = computed(() => {
  if (!actorCombatant.value || !targetCombatant.value) return null;
  if (actorCombatant.value.x == null || targetCombatant.value.x == null) return null;
  return chebyshevDistance(actorCombatant.value, targetCombatant.value);
});

function resetSelection() {
  const casters = casterCombatants.value;
  if (!casters.some((c) => c.actorId === form.actorId)) {
    const preferred = casters.find((c) => c.x != null) || casters[0];
    form.actorId = preferred ? preferred.actorId : '';
  }
  if (!combatants.value.some((c) => c.actorId === form.targetActorId)) {
    const preferred = combatants.value.find((c) => c.x != null) || combatants.value[0];
    form.targetActorId = preferred ? preferred.actorId : '';
  }
}

watch(combatants, resetSelection, { immediate: true, deep: true });

function combatantLabel(combatant) {
  const placed = combatant.x == null ? '未放置' : `(${combatant.x}, ${combatant.y})`;
  return `${combatant.name} · ${placed} · 先攻 ${combatant.initiative ?? '未投'}`;
}

function buildPayload() {
  if (!Number.isInteger(toInteger(form.range, -1)) || toInteger(form.range, -1) < 0) {
    throw new Error('range 必须是非负整数格。');
  }
  const payload = {
    op: form.op,
    actorId: form.actorId,
    targetActorId: form.targetActorId,
    range: toInteger(form.range, 0),
  };
  if (!payload.actorId || !payload.targetActorId) throw new Error('请选择施放者与目标。');
  if (form.op === 'addBuff' || form.op === 'removeBuff') {
    const buffId = form.buffId.trim();
    if (!buffId) throw new Error('请输入 buffId。');
    payload.buffId = buffId;
    if (form.op === 'addBuff') {
      const stacks = toInteger(form.stacks, 0);
      if (stacks < 1) throw new Error('addBuff.stacks 必须是正整数。');
      payload.stacks = stacks;
      if (form.name.trim()) payload.name = form.name.trim();
      if (form.maxStacks !== '' && form.maxStacks != null) {
        const maxStacks = toInteger(form.maxStacks, 0);
        if (maxStacks < 1 || stacks > maxStacks) throw new Error('maxStacks 必须是正整数且不小于 stacks。');
        payload.maxStacks = maxStacks;
      }
      payload.note = form.note || '';
    } else if (form.stacks !== '' && form.stacks != null) {
      const stacks = toInteger(form.stacks, 0);
      if (stacks < 1) throw new Error('removeBuff.stacks 留空表示移除整条；填写时必须是正整数。');
      payload.stacks = stacks;
    }
    return payload;
  }
  if (form.op === 'restoreHealth') {
    for (const key of ['b', 'l', 'a']) {
      const value = toInteger(form[key], -1);
      if (value < 0) throw new Error('restoreHealth 的 b / l / a 必须是非负整数。');
      payload[key] = value;
    }
    if (payload.b + payload.l + payload.a < 1) throw new Error('restoreHealth 至少需要 b、l、a 之一大于 0。');
    return payload;
  }
  if (form.op === 'grantTempHealth') {
    const value = toInteger(form.value, 0);
    if (value < 1) throw new Error('grantTempHealth.value 必须是正整数。');
    payload.value = value;
    return payload;
  }
  if (form.op === 'dealDamage') {
    const amount = toInteger(form.amount, 0);
    if (amount < 1) throw new Error('dealDamage.amount 必须是正整数。');
    payload.amount = amount;
    payload.severity = form.severity;
    return payload;
  }
  throw new Error('未知 op。');
}

async function submitOp() {
  localError.value = '';
  if (!isOwner.value) return;
  if (!active.value) {
    localError.value = '当前没有进行中的战斗遭遇，运行期 op 只能在 active 遭遇中调用。';
    return;
  }
  let payload;
  try {
    payload = buildPayload();
  } catch (e) {
    localError.value = e.message;
    return;
  }
  await mutateRoom(`执行 OP：${payload.op}`, ({ revision, roomId }) => (
    api.rooms.executeOp(roomId, { revision, ...payload })
  ), { successMessage: `OP ${payload.op} 已执行，结果见右侧结算记录。` });
}
</script>

<template>
  <div v-if="current && isOwner" class="adv-tab-pane">
    <p v-if="localError" class="adv-alert adv-alert-error">{{ localError }}</p>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>运行期 OP 调用</h2>
          <p class="adv-hint">
            统一调用 <code>POST /api/rooms/:roomId/ops</code>。每次携带当前 revision、actorId（施放者）、targetActorId、range（非负整数格）和 op 参数。
            双方必须是 active 遭遇中已放置的参战者，Chebyshev 距离不得超过 range。
          </p>
        </div>
        <span class="adv-badge" :class="active ? 'adv-badge-danger' : ''">
          {{ active ? '进行中的遭遇：' + active.name : '当前无 active 遭遇' }}
        </span>
      </div>

      <div v-if="!active" class="adv-state-box adv-empty">
        <strong>当前没有 active 遭遇</strong>
        <span>运行期 op 需要房间在 active 遭遇中执行。请先到「战斗」开始一个遭遇，并把相关单位放置到战斗地图上。</span>
      </div>

      <template v-else>
        <div class="adv-form-grid three">
          <label class="adv-field">
            <span>op *</span>
            <select v-model="form.op" class="adv-input">
              <option v-for="option in OP_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
          </label>
          <label class="adv-field">
            <span>施放者 actorId *</span>
            <select v-model="form.actorId" class="adv-input">
              <option v-if="!casterCombatants.length" value="">无可控制的参战者</option>
              <option v-for="combatant in casterCombatants" :key="combatant.actorId" :value="combatant.actorId">
                {{ combatantLabel(combatant) }}
              </option>
            </select>
          </label>
          <label class="adv-field">
            <span>目标 targetActorId *</span>
            <select v-model="form.targetActorId" class="adv-input">
              <option v-if="!combatants.length" value="">没有参战者</option>
              <option v-for="combatant in combatants" :key="combatant.actorId" :value="combatant.actorId">
                {{ combatantLabel(combatant) }}
              </option>
            </select>
          </label>
        </div>

        <div class="adv-form-grid two">
          <label class="adv-field">
            <span>range（格）*</span>
            <input v-model.number="form.range" class="adv-input" type="number" min="0" step="1" />
          </label>
          <div class="adv-field adv-field-end">
            <span>距离预览</span>
            <div class="adv-hint">
              <template v-if="distance != null">施放者与目标当前 Chebyshev 距离：<b>{{ distance }} 格</b>（range 需 ≥ {{ distance }}）</template>
              <template v-else>施放者或目标尚未放置，后端会拒绝执行。</template>
            </div>
          </div>
        </div>

        <div class="adv-subpanel">
          <div class="adv-subpanel-head"><b>op 参数</b></div>
          <template v-if="form.op === 'addBuff'">
            <div class="adv-form-grid four">
              <label class="adv-field">
                <span>buffId *</span>
                <input v-model="form.buffId" class="adv-input" type="text" placeholder="burn" />
              </label>
              <label class="adv-field">
                <span>name</span>
                <input v-model="form.name" class="adv-input" type="text" placeholder="燃烧（默认同 buffId）" />
              </label>
              <label class="adv-field">
                <span>stacks / value</span>
                <input v-model.number="form.stacks" class="adv-input" type="number" min="1" step="1" />
              </label>
              <label class="adv-field">
                <span>maxStacks（可选）</span>
                <input v-model="form.maxStacks" class="adv-input" type="number" min="1" step="1" placeholder="不设上限" />
              </label>
            </div>
            <label class="adv-field">
              <span>note</span>
              <input v-model="form.note" class="adv-input" type="text" placeholder="状态说明（可选）" />
            </label>
            <p class="adv-hint">同一 actor + buffId 累加 stacks，有 maxStacks 时封顶；已有状态不传 maxStacks 会保留原上限。</p>
          </template>

          <template v-else-if="form.op === 'removeBuff'">
            <div class="adv-form-grid two">
              <label class="adv-field">
                <span>buffId *</span>
                <input v-model="form.buffId" class="adv-input" type="text" placeholder="burn" />
              </label>
              <label class="adv-field">
                <span>stacks / value（留空=移除整条）</span>
                <input v-model="form.stacks" class="adv-input" type="number" min="1" step="1" placeholder="留空移除整条" />
              </label>
            </div>
            <p class="adv-hint">指定层数时减少对应层数，降到 0 自动删除。</p>
          </template>

          <template v-else-if="form.op === 'restoreHealth'">
            <div class="adv-form-grid three">
              <label class="adv-field">
                <span>b（轻伤恢复为完好）</span>
                <input v-model.number="form.b" class="adv-input" type="number" min="0" step="1" />
              </label>
              <label class="adv-field">
                <span>l（重伤恢复为完好）</span>
                <input v-model.number="form.l" class="adv-input" type="number" min="0" step="1" />
              </label>
              <label class="adv-field">
                <span>a（恶化恢复为完好）</span>
                <input v-model.number="form.a" class="adv-input" type="number" min="0" step="1" />
              </label>
            </div>
            <p class="adv-hint">至少一项大于 0；不传或传 0 的槽不恢复。</p>
          </template>

          <template v-else-if="form.op === 'grantTempHealth'">
            <label class="adv-field">
              <span>value（正整数）</span>
              <input v-model.number="form.value" class="adv-input" type="number" min="1" step="1" />
            </label>
            <p class="adv-hint">与当前临时生命取高，不叠加、不降低。</p>
          </template>

          <template v-else-if="form.op === 'dealDamage'">
            <div class="adv-form-grid two">
              <label class="adv-field">
                <span>amount（正整数）</span>
                <input v-model.number="form.amount" class="adv-input" type="number" min="1" step="1" />
              </label>
              <label class="adv-field">
                <span>severity</span>
                <select v-model="form.severity" class="adv-input">
                  <option value="B">B · 轻伤</option>
                  <option value="L">L · 重伤</option>
                  <option value="A">A · 恶化</option>
                </select>
              </label>
            </div>
            <p class="adv-hint">固定伤害，不经过攻击命中检定。</p>
          </template>
        </div>

        <div class="adv-actions">
          <button type="button" class="adv-btn primary" :disabled="roomState.busy" @click="submitOp">
            {{ roomState.busy ? '执行中…' : '执行运行期 OP' }}
          </button>
          <span class="adv-hint">后端成功响应会返回新快照与 result；若 revision 冲突会自动刷新快照并提示核对后重试。</span>
        </div>
      </template>
    </section>

    <section class="adv-panel">
      <details class="adv-details">
        <summary>运行期 op 参数速查</summary>
        <ul class="adv-help-list">
          <li><code>addBuff</code>：buffId 必填；name 默认 buffId；stacks / value 默认 1；可选 maxStacks、note。</li>
          <li><code>removeBuff</code>：buffId 必填；stacks / value 可选，省略 = 移除整条。</li>
          <li><code>restoreHealth</code>：b / l / a 可选非负整数，至少一项大于 0。</li>
          <li><code>grantTempHealth</code>：value 正整数，与当前临时生命取高。</li>
          <li><code>dealDamage</code>：amount 正整数，severity 为 B / L / A（默认 L）。</li>
          <li>公共字段（后端额外要求）：revision、actorId、targetActorId、range（非负整数格）。</li>
        </ul>
      </details>
    </section>
  </div>
</template>
