<script setup>
// 轮回之境 · 冒险房间工作台（真实后端数据）：探索、战斗、地图、怪物、动态角色、休息、奖励与 OP。
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useApp } from '../composables/useApp';
import BackendAccount from '../components/BackendAccount.vue';
import ResultView from '../components/ResultView.vue';
import RoomOverview from '../components/RoomOverview.vue';
import RoomBattle from '../components/RoomBattle.vue';
import RoomMaps from '../components/RoomMaps.vue';
import RoomMonsters from '../components/RoomMonsters.vue';
import RoomActors from '../components/RoomActors.vue';
import RoomRest from '../components/RoomRest.vue';
import RoomRewards from '../components/RoomRewards.vue';
import RoomOps from '../components/RoomOps.vue';
import RoomSettings from '../components/RoomSettings.vue';
import {
  backend,
  clearActivity,
  clearMessages,
  connectRoomEvents,
  disconnectRoomEvents,
  refreshRoom,
  roomState,
} from '../js/room-store.js';
import { releaseMapImages } from '../js/map-images.js';
import { resolveRoomTab, roomClockLabel, TEAM_LABELS, visibleRoomTabs } from '../js/room-utils.js';

const { go } = useApp();

const POLL_INTERVAL_MS = 5000;
const SESSION_TAB_KEY = 'infweb.realm.tab';
const VALID_ROOM_TABS = new Set([
  'overview', 'battle', 'maps', 'monsters', 'actors', 'rest', 'rewards', 'console', 'settings',
]);
let pollTimer = null;

function readSavedTab(roomId) {
  if (!roomId) return 'overview';
  try {
    if (typeof sessionStorage === 'undefined') return 'overview';
    const raw = sessionStorage.getItem(SESSION_TAB_KEY);
    if (!raw) return 'overview';
    const parsed = JSON.parse(raw);
    const savedTab = parsed && parsed.tab === 'ops' ? 'console' : (parsed && parsed.tab);
    if (parsed && parsed.roomId === roomId && VALID_ROOM_TABS.has(savedTab)) {
      return savedTab;
    }
  } catch (e) {
    /* 忽略（隐私模式或损坏数据） */
  }
  return 'overview';
}

function saveRoomTab(roomId, tab) {
  if (!roomId || !VALID_ROOM_TABS.has(tab)) return;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(SESSION_TAB_KEY, JSON.stringify({ roomId, tab }));
    }
  } catch (e) {
    /* 忽略 */
  }
}

function clearSavedTab() {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(SESSION_TAB_KEY);
    }
  } catch (e) {
    /* 忽略 */
  }
}

const initialRoomId = (roomState.current && roomState.current.room && roomState.current.room.id)
  || roomState.selectedId
  || '';
const activeTab = ref(readSavedTab(initialRoomId));
const current = computed(() => roomState.current);
const room = computed(() => current.value && current.value.room);
const isOwner = computed(() => !!(
  room.value && backend.user && room.value.ownerUserId === backend.user.id
));

const tabs = computed(() => visibleRoomTabs(current.value, isOwner.value));
const visibleActiveTab = computed(() => resolveRoomTab(activeTab.value, isOwner.value));
const activeEncounter = computed(() => current.value && current.value.activeEncounter);
const turnOrder = computed(() => (
  Array.isArray(activeEncounter.value?.turnOrder) ? activeEncounter.value.turnOrder : []
));
const historyCollapsed = ref(false);

watch([room, visibleActiveTab], ([loadedRoom, tab]) => {
  // 房间快照尚未加载完成时 isOwner 暂为 false，此时不要提前覆盖房主专属页签。
  if (!loadedRoom) return;
  if (activeTab.value !== tab) activeTab.value = tab;
  saveRoomTab(loadedRoom.id, activeTab.value);
});

watch(
  () => [room.value && room.value.id, backend.token],
  ([roomId, token]) => {
    if (roomId && token) connectRoomEvents(roomId);
    else disconnectRoomEvents();
  },
  { immediate: true },
);

async function pollRoom() {
  if (!backend.token || !roomState.current || roomState.busy || roomState.currentLoading) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  await refreshRoom(undefined, { silent: true });
}

onMounted(() => {
  if (backend.token && !roomState.current && roomState.selectedId) {
    refreshRoom(roomState.selectedId);
  }
  // 轮询最新快照，让成员端在房主开始战斗或他人行动后自动看到变化。
  pollTimer = window.setInterval(pollRoom, POLL_INTERVAL_MS);
});

onBeforeUnmount(() => {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
  disconnectRoomEvents();
  releaseMapImages();
});

function backToRooms() {
  clearSavedTab();
  go('realm');
}

function setTab(id) {
  if (resolveRoomTab(id, isOwner.value) !== id) return;
  activeTab.value = id;
  saveRoomTab((room.value && room.value.id) || roomState.selectedId, id);
}

function manualRefresh() {
  clearMessages();
  refreshRoom(undefined, { showNotice: true });
}

function onRoomLeft() {
  clearSavedTab();
  activeTab.value = 'overview';
  go('realm');
}

function retryLoad() {
  clearMessages();
  refreshRoom(roomState.selectedId || undefined);
}

function formatLogTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('zh-CN', { hour12: false });
}

function modeLabel(mode) {
  return mode === 'combat' ? '战斗模式' : '探索模式';
}
</script>

<template>
  <div class="adv-workbench">
    <header class="adv-topbar">
      <div class="adv-topbar-left">
        <button type="button" class="adv-btn ghost small" @click="backToRooms">← 返回房间列表</button>
        <div>
          <span class="adv-eyebrow">轮回之境 · 冒险房间</span>
          <h1>{{ room ? room.name : '选择或打开一个房间' }}</h1>
          <p v-if="room" class="adv-topbar-desc">{{ room.description || '（无房间说明）' }}</p>
        </div>
      </div>
      <div v-if="room" class="adv-topbar-meta">
        <span class="adv-badge" :class="room.mode === 'combat' ? 'adv-badge-danger' : 'adv-badge-ok'">
          {{ modeLabel(room.mode) }}
        </span>
        <span v-if="roomState.sseConnected" class="adv-badge adv-badge-ok" title="已建立 SSE 实时推送连接">● 实时同步</span>
        <span class="adv-meta-item">房间时间 <b>{{ roomClockLabel(room.clockMinutes) }}</b></span>
        <span class="adv-meta-item">revision <b>{{ room.revision }}</b></span>
        <span v-if="backend.user" class="adv-meta-item">用户 <b>{{ backend.user.username }}</b></span>
        <button type="button" class="adv-btn ghost small" :disabled="roomState.currentLoading" @click="manualRefresh">
          {{ roomState.currentLoading ? '刷新中…' : '刷新最新快照' }}
        </button>
      </div>
    </header>

    <template v-if="!backend.token || !backend.user">
      <BackendAccount />
      <div class="adv-panel adv-login-hint">
        <p class="adv-hint">登录后即可进入房间工作台。</p>
        <button type="button" class="adv-btn ghost small" @click="backToRooms">返回房间列表</button>
      </div>
    </template>

    <template v-else-if="!room && roomState.currentLoading">
      <div class="adv-state-box">正在加载房间快照…</div>
    </template>

    <template v-else-if="!room">
      <div class="adv-panel adv-empty-panel">
        <h2>尚未打开房间</h2>
        <p v-if="roomState.error" class="adv-alert adv-alert-error">{{ roomState.error }}</p>
        <p v-else class="adv-hint">请从房间列表创建 / 加入一个房间，或刷新重试当前选择的房间。</p>
        <div class="adv-actions">
          <button type="button" class="adv-btn primary" @click="backToRooms">前往房间列表</button>
          <button v-if="roomState.selectedId" type="button" class="adv-btn ghost" :disabled="roomState.currentLoading" @click="retryLoad">
            重试加载
          </button>
        </div>
      </div>
    </template>

    <template v-else-if="current && room">
      <div class="adv-message-stack">
        <p v-if="roomState.error" class="adv-alert adv-alert-error">{{ roomState.error }}</p>
        <p v-if="roomState.conflict" class="adv-alert adv-alert-error">
          版本冲突：{{ roomState.conflict.message }}（快照已刷新，请核对后重试）
        </p>
        <p v-if="roomState.notice" class="adv-alert adv-alert-info">{{ roomState.notice }}</p>
      </div>

      <nav class="adv-tabs" aria-label="房间功能">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          class="adv-tab-btn"
          :class="{ active: visibleActiveTab === tab.id }"
          @click="setTab(tab.id)"
        >
          {{ tab.label }}
          <span v-if="tab.badge !== '' && tab.badge !== undefined && tab.badge !== null" class="adv-tab-badge">{{ tab.badge }}</span>
        </button>
      </nav>

      <div class="adv-workbench-body">
        <main class="adv-main-pane">
          <RoomOverview v-if="visibleActiveTab === 'overview'" @navigate="setTab" />
          <RoomBattle v-else-if="visibleActiveTab === 'battle'" @navigate="setTab" />
          <RoomMaps v-else-if="isOwner && visibleActiveTab === 'maps'" />
          <RoomMonsters v-else-if="isOwner && visibleActiveTab === 'monsters'" />
          <RoomActors v-else-if="visibleActiveTab === 'actors'" />
          <RoomRest v-else-if="visibleActiveTab === 'rest'" />
          <RoomRewards v-else-if="isOwner && visibleActiveTab === 'rewards'" />
          <RoomOps v-else-if="visibleActiveTab === 'console'" />
          <RoomSettings v-else-if="visibleActiveTab === 'settings'" @left="onRoomLeft" />
        </main>

        <aside class="adv-result-side">
          <!-- 行动次序：固定在战斗历史记录上方 -->
          <section v-if="turnOrder.length" class="adv-turn-order-docked" aria-label="行动次序">
            <div class="adv-turn-order-head">
              <h2>行动次序</h2>
              <span class="adv-hint">第 {{ activeEncounter.round }} 轮</span>
            </div>
            <ol class="adv-turn-order-list">
              <li
                v-for="item in turnOrder"
                :key="item.combatantId"
                class="adv-turn-order-item"
                :class="{ current: item.isCurrent }"
              >
                <span class="adv-turn-order-num">{{ item.order }}</span>
                <span class="adv-turn-order-info">
                  <b>{{ item.name }}</b>
                  <span class="adv-hint">{{ TEAM_LABELS[item.team] || item.team }} · 先攻 {{ item.initiative }}</span>
                </span>
                <span v-if="item.isCurrent" class="adv-badge adv-badge-accent">当前行动者</span>
              </li>
            </ol>
          </section>

          <!-- 战斗历史记录 / 结算记录：支持折叠 -->
          <div class="adv-result-side-head">
            <button
              type="button"
              class="adv-collapse-toggle"
              :aria-expanded="!historyCollapsed"
              @click="historyCollapsed = !historyCollapsed"
            >
              <span class="adv-editor-chevron">{{ historyCollapsed ? '▸' : '▾' }}</span>
              <div>
                <span class="adv-eyebrow">战斗历史记录</span>
                <h2>结算记录 <small v-if="roomState.activity.length">({{ roomState.activity.length }})</small></h2>
              </div>
            </button>
            <button
              v-if="roomState.activity.length && !historyCollapsed"
              type="button"
              class="adv-btn ghost small"
              @click="clearActivity"
            >
              清空记录
            </button>
          </div>

          <template v-if="!historyCollapsed">
            <ResultView :result="roomState.lastResult" :label="roomState.lastResultLabel" />

            <div v-if="roomState.activity.length" class="adv-activity-list">
              <div class="adv-activity-title">本次房间行动记录（最近 {{ roomState.activity.length }} 条）</div>
              <details v-for="item in roomState.activity" :key="item.id" class="adv-activity-item">
                <summary>
                  <span class="adv-activity-label">{{ item.label }}</span>
                  <span class="adv-activity-time">{{ formatLogTime(item.at) }}</span>
                </summary>
                <ResultView :result="item.result" :label="item.label" />
              </details>
            </div>
          </template>
          <p v-else class="adv-hint">战斗历史记录已折叠，点击上方标题展开。</p>
        </aside>
      </div>
    </template>
  </div>
</template>
