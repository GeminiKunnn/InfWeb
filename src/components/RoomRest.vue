<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { api } from '../js/backend-api.js';
import { backend, mutateRoom, roomState } from '../js/room-store.js';
import {
  ATTRIBUTE_OPTIONS,
  formatDateText,
  REST_CHOICES,
  roomClockLabel,
  toInteger,
} from '../js/room-utils.js';

const current = computed(() => roomState.current);
const room = computed(() => current.value && current.value.room);
const isOwner = computed(() => !!(
  current.value && backend.user && room.value && room.value.ownerUserId === backend.user.id
));
const characterActors = computed(() => (
  Array.isArray(current.value?.actors) ? current.value.actors.filter((actor) => actor.kind === 'character') : []
));
const rests = computed(() => (Array.isArray(current.value?.rests) ? current.value.rests : []));
const inCombat = computed(() => !!(
  current.value && (current.value.activeEncounter || current.value.setupEncounter || room.value.mode === 'combat')
));

const localError = ref('');
const minutes = ref(60);
const restForm = reactive({ type: 'short' });
const participantState = reactive({});

function choicesFor(type) {
  return REST_CHOICES[type] || REST_CHOICES.short;
}

function resetChoices() {
  const first = choicesFor(restForm.type)[0].value;
  for (const actor of characterActors.value) {
    if (!participantState[actor.id]) {
      participantState[actor.id] = { selected: false, choice: first, attribute: 'strength' };
    } else if (!choicesFor(restForm.type).some((item) => item.value === participantState[actor.id].choice)) {
      participantState[actor.id].choice = first;
    }
  }
  const ids = new Set(characterActors.value.map((actor) => actor.id));
  for (const key of Object.keys(participantState)) {
    if (!ids.has(key)) delete participantState[key];
  }
}

watch(characterActors, resetChoices, { immediate: true, deep: true });
watch(() => restForm.type, resetChoices);

function actorName(actorId) {
  if (!current.value) return actorId;
  const actors = Array.isArray(current.value.actors) ? current.value.actors : [];
  const actor = actors.find((item) => item.id === actorId);
  return actor ? actor.name : actorId;
}

function attributeName(attributeId) {
  const attribute = ATTRIBUTE_OPTIONS.find((item) => item.id === attributeId);
  return attribute ? attribute.name : attributeId;
}

function choiceLabel(kind, choice) {
  const list = REST_CHOICES[kind] || [];
  const found = list.find((item) => item.value === choice);
  return found ? found.label : choice;
}

function selectAll() {
  for (const actor of characterActors.value) {
    participantState[actor.id].selected = true;
  }
}

function clearAll() {
  for (const actor of characterActors.value) {
    participantState[actor.id].selected = false;
  }
}

async function submitTime() {
  localError.value = '';
  if (!isOwner.value) return;
  const value = toInteger(minutes.value, 0);
  if (value < 1) {
    localError.value = '推进时间必须是正整数分钟。';
    return;
  }
  await mutateRoom('推进房间时间', ({ revision, roomId }) => (
    api.rooms.advanceTime(roomId, { revision, minutes: value })
  ), { successMessage: `房间时间已推进 ${value} 分钟。` });
}

async function submitRest() {
  localError.value = '';
  if (!isOwner.value) return;
  if (inCombat.value) {
    localError.value = '当前处于战斗模式或有进行中的遭遇，不能开启休息。';
    return;
  }
  const selected = characterActors.value.filter((actor) => participantState[actor.id]?.selected);
  if (!selected.length) {
    localError.value = '请至少选择一名参与休息的角色动态对象。';
    return;
  }
  const participants = [];
  for (const actor of selected) {
    const state = participantState[actor.id];
    const entry = { actorId: actor.id, choice: state.choice };
    if (state.choice === 'recover-attribute-damage') {
      if (!state.attribute) {
        localError.value = `请为 ${actor.name} 选择要恢复的属性伤害类型。`;
        return;
      }
      if (!(actor.state?.attributeDamage?.[state.attribute] > 0)) {
        localError.value = `${actor.name} 的「${attributeName(state.attribute)}」属性伤害为 0，不能选择该项恢复。`;
        return;
      }
      entry.attribute = state.attribute;
    }
    participants.push(entry);
  }
  await mutateRoom('开启休息', ({ revision, roomId }) => (
    api.rooms.rest(roomId, { revision, type: restForm.type, participants })
  ), { successMessage: restForm.type === 'short' ? '短休已完成（120 分钟）。' : '长休已完成（480 分钟）。' });
}

function restDetailText(kind, detail) {
  const parts = [choiceLabel(kind, detail.choice)];
  if (detail.restored !== undefined) parts.push(`恢复 ${detail.restored} 点`);
  if (detail.converted !== undefined) parts.push(`转化 ${detail.converted} 点`);
  if (detail.attribute) parts.push(`属性 ${attributeName(detail.attribute)}`);
  if (detail.remaining !== undefined) parts.push(`剩余 ${detail.remaining} 点`);
  if (detail.roll !== undefined) {
    parts.push(`掷骰 ${detail.roll} + 加成 ${detail.bonus}，恢复 ${detail.recovered}，当前 ${detail.current}/${detail.max}`);
  }
  return parts.join(' · ');
}
</script>

<template>
  <div v-if="current && room" class="adv-tab-pane">
    <p v-if="localError" class="adv-alert adv-alert-error">{{ localError }}</p>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>房间时间</h2>
          <p class="adv-hint">当前房间时间：<b>{{ roomClockLabel(room.clockMinutes) }}</b>（clockMinutes = {{ room.clockMinutes }}）。只能由房主推进。</p>
        </div>
        <span v-if="!isOwner" class="adv-badge">仅房主可操作</span>
      </div>
      <form class="adv-inline-form" @submit.prevent="submitTime">
        <label class="adv-inline-field">
          <span>推进分钟数</span>
          <input v-model.number="minutes" class="adv-input small-input" type="number" min="1" step="1" :disabled="!isOwner" />
        </label>
        <button type="submit" class="adv-btn primary small" :disabled="!isOwner || roomState.busy">推进时间</button>
        <span class="adv-hint">例如探索 60 分钟、旅行 240 分钟。短休固定 120 分钟，长休固定 480 分钟。</span>
      </form>
    </section>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>短休 / 长休</h2>
          <p class="adv-hint">仅探索模式且无 active 遭遇时可开始；由房主提交参与者与每人选择。最近 24 小时短休总计 ≤ 240 分钟、长休总计 ≤ 480 分钟。</p>
        </div>
        <span class="adv-badge" :class="inCombat ? 'adv-badge-danger' : 'adv-badge-ok'">
          {{ inCombat ? '遭遇准备 / 战斗中 · 不可休息' : '探索模式 · 可休息' }}
        </span>
      </div>

      <div v-if="!isOwner" class="adv-state-box">只有房主可以开启休息；下方可查看休息历史。</div>
      <template v-else>
        <div v-if="!characterActors.length" class="adv-state-box adv-empty">
          <strong>还没有角色动态对象</strong>
          <span>先在「角色动态」中把自己的角色卡加入房间，才能作为休息参与者。</span>
        </div>
        <form v-else class="adv-form" @submit.prevent="submitRest">
          <div class="adv-form-grid two">
            <label class="adv-field">
              <span>休息类型</span>
              <select v-model="restForm.type" class="adv-input">
                <option value="short">短休 short · 120 分钟（每人三选一）</option>
                <option value="long">长休 long · 480 分钟（每人四选一）</option>
              </select>
            </label>
            <div class="adv-field">
              <span>参与者操作</span>
              <div class="adv-actions">
                <button type="button" class="adv-btn ghost small" @click="selectAll">全选角色</button>
                <button type="button" class="adv-btn ghost small" @click="clearAll">清空选择</button>
              </div>
            </div>
          </div>

          <div class="adv-rest-participants">
            <div v-for="actor in characterActors" :key="actor.id" class="adv-rest-participant">
              <label class="adv-check-label">
                <input v-model="participantState[actor.id].selected" type="checkbox" />
                <span class="adv-avatar sm" :style="{ background: actor.color || undefined }">{{ actor.icon || actor.name.slice(0, 1) }}</span>
                <b>{{ actor.name }}</b>
                <span class="adv-hint">
                  完好 {{ actor.state?.health?.intact ?? 0 }} / B {{ actor.state?.health?.b ?? 0 }} / L {{ actor.state?.health?.l ?? 0 }} / A {{ actor.state?.health?.a ?? 0 }} · 意志 {{ actor.state?.willpower?.current ?? 0 }}/{{ actor.maxWillpower }}
                </span>
              </label>
              <div class="adv-rest-choice">
                <select v-model="participantState[actor.id].choice" class="adv-input" :disabled="!participantState[actor.id].selected">
                  <option v-for="choice in choicesFor(restForm.type)" :key="choice.value" :value="choice.value">
                    {{ choice.label }}
                  </option>
                </select>
                <select
                  v-if="participantState[actor.id].choice === 'recover-attribute-damage'"
                  v-model="participantState[actor.id].attribute"
                  class="adv-input"
                  :disabled="!participantState[actor.id].selected"
                >
                  <option v-for="attribute in ATTRIBUTE_OPTIONS" :key="attribute.id" :value="attribute.id">
                    {{ attribute.name }}（现有伤害 {{ actor.state?.attributeDamage?.[attribute.id] || 0 }}）
                  </option>
                </select>
              </div>
            </div>
          </div>

          <div class="adv-actions">
            <button type="submit" class="adv-btn primary" :disabled="roomState.busy || inCombat">
              {{ roomState.busy ? '处理中…' : (restForm.type === 'short' ? '开始并完成短休（120 分钟）' : '开始并完成长休（480 分钟）') }}
            </button>
            <span v-if="inCombat" class="adv-hint">战斗初始化或战斗期间不能休息，请先取消初始化或结束当前遭遇。</span>
          </div>
        </form>
      </template>
    </section>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>休息历史 <small>{{ rests.length }} 次</small></h2>
          <p class="adv-hint">展示每次休息的时长、房间时间段与每个参与者的选择及恢复结果。</p>
        </div>
      </div>
      <div v-if="!rests.length" class="adv-state-box">暂无休息记录。</div>
      <div v-else class="adv-rest-history">
        <article v-for="rest in rests" :key="rest.id" class="adv-rest-history-item">
          <div class="adv-history-head">
            <b>{{ rest.kind === 'short' ? '短休' : '长休' }}</b>
            <span class="adv-badge" :class="rest.kind === 'long' ? 'adv-badge-accent' : ''">
              {{ rest.durationMinutes }} 分钟
            </span>
            <span class="adv-hint">
              {{ roomClockLabel(rest.startedMinute) }} → {{ roomClockLabel(rest.endedMinute) }} ·
              {{ formatDateText(rest.createdAt) }}
            </span>
          </div>
          <ul class="adv-rest-details">
            <li v-for="(detail, index) in rest.details" :key="index">
              <b>{{ actorName(detail.actorId) }}</b>：{{ restDetailText(rest.kind, detail) }}
            </li>
          </ul>
        </article>
      </div>
    </section>
  </div>
</template>
