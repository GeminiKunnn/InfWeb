<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { api } from '../js/backend-api.js';
import { backend, roomState } from '../js/room-store.js';
import {
  formatDateText,
  OUTCOME_LABELS,
  rewardSummaryText,
} from '../js/room-utils.js';

const current = computed(() => roomState.current);
const room = computed(() => current.value && current.value.room);
const isOwner = computed(() => !!(
  current.value && backend.user && room.value && room.value.ownerUserId === backend.user.id
));

const encounters = ref([]);
const loading = ref(false);
const error = ref('');
const collapsed = ref(false);
let loadSequence = 0;

async function loadHistory() {
  if (!room.value) return;
  const sequence = ++loadSequence;
  loading.value = true;
  error.value = '';
  try {
    const result = await api.rooms.listEncounters(room.value.id);
    if (sequence !== loadSequence) return;
    encounters.value = Array.isArray(result.encounters) ? result.encounters : [];
  } catch (e) {
    if (sequence !== loadSequence) return;
    error.value = '读取遭遇历史失败';
  } finally {
    if (sequence === loadSequence) loading.value = false;
  }
}

function isActiveEncounter(encounter) {
  const phase = encounter && (encounter.phase || encounter.status);
  return phase === 'active';
}

onMounted(loadHistory);

watch(() => room.value && room.value.id, () => {
  encounters.value = [];
  loadHistory();
});

// 房间 revision 变化意味着发生了 mutation（或轮询到别人的操作）；重新拉取当前/已结束的遭遇列表。
watch(() => room.value && room.value.revision, (revision, previous) => {
  if (previous !== undefined && room.value) loadHistory();
});

function refreshHistory() {
  loadHistory();
}
</script>

<template>
  <section v-if="room" class="adv-panel adv-history-panel">
    <div class="adv-panel-head">
      <button
        type="button"
        class="adv-collapse-toggle"
        :aria-expanded="!collapsed"
        @click="collapsed = !collapsed"
      >
        <span class="adv-editor-chevron">{{ collapsed ? '▸' : '▾' }}</span>
        <div>
          <h2>遭遇历史 <small>{{ encounters.length }} 条</small></h2>
          <p class="adv-hint">
            {{ isOwner
              ? '包括进行中与已结束的遭遇、参战者与奖励配置；初始化草稿不会出现在历史里。'
              : '包括进行中与已结束的遭遇与参战者记录。' }}
          </p>
        </div>
      </button>
      <button type="button" class="adv-btn ghost small" :disabled="loading" @click="refreshHistory">
        {{ loading ? '加载中…' : '刷新遭遇历史' }}
      </button>
    </div>
    <template v-if="!collapsed">
      <p v-if="error" class="adv-alert adv-alert-error">{{ error }}</p>
      <div v-if="loading && !encounters.length" class="adv-state-box">正在读取遭遇历史…</div>
      <div v-else-if="!encounters.length" class="adv-state-box">暂无遭遇历史。</div>
      <div v-else class="adv-history-list">
        <article v-for="encounter in encounters" :key="encounter.id" class="adv-history-item">
          <div class="adv-history-head">
            <b>{{ encounter.name }}</b>
            <span class="adv-badge" :class="isActiveEncounter(encounter) ? 'adv-badge-danger' : ''">
              {{ isActiveEncounter(encounter) ? '进行中' : '已结束' }}
            </span>
            <span v-if="encounter.outcome" class="adv-badge">
              {{ OUTCOME_LABELS[encounter.outcome] || encounter.outcome }}
            </span>
            <span class="adv-hint">第 {{ encounter.round }} 轮 · 创建于 {{ formatDateText(encounter.createdAt) }}</span>
          </div>
          <p class="adv-hint">
            遭遇 ID：<code>{{ encounter.id }}</code> · 参战者 {{ (encounter.combatants || []).length }} 个
            <template v-if="encounter.endedAt"> · 结束于 {{ formatDateText(encounter.endedAt) }}</template>
          </p>
          <p v-if="isOwner && encounter.reward" class="adv-hint">
            奖励配置：{{ rewardSummaryText(encounter.reward) }}
          </p>
        </article>
      </div>
    </template>
  </section>
</template>
