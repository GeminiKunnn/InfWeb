<script setup>
import { computed, ref, watch } from 'vue';
import { backend, roomState } from '../js/room-store.js';
import { ensureMapImage, mapImages } from '../js/map-images.js';
import { formatDateText, roomClockLabel } from '../js/room-utils.js';
import RoomEncounterHistory from './RoomEncounterHistory.vue';

const emit = defineEmits(['navigate']);

const current = computed(() => roomState.current);
const room = computed(() => current.value && current.value.room);
const members = computed(() => (Array.isArray(current.value?.members) ? current.value.members : []));
const actors = computed(() => (Array.isArray(current.value?.actors) ? current.value.actors : []));
const rests = computed(() => (Array.isArray(current.value?.rests) ? current.value.rests : []));
const maps = computed(() => (Array.isArray(current.value?.maps) ? current.value.maps : []));
const monsters = computed(() => (Array.isArray(current.value?.monsters) ? current.value.monsters : []));
const rewards = computed(() => (Array.isArray(current.value?.rewards) ? current.value.rewards : []));
const owner = computed(() => {
  if (!current.value || !room.value) return null;
  return members.value.find((m) => m.userId === room.value.ownerUserId) || null;
});
const isOwner = computed(() => !!(
  current.value && backend.user && room.value && room.value.ownerUserId === backend.user.id
));
const sceneMap = computed(() => (current.value && current.value.sceneMap) || null);
const allowCharacterSync = computed(() => room.value?.settings?.allowCharacterSync === true);

watch(() => sceneMap.value && sceneMap.value.id, (mapId) => {
  if (mapId) ensureMapImage(mapId);
}, { immediate: true });

const copied = ref(false);
async function copyRoomId() {
  if (!room.value) return;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(room.value.id);
      copied.value = true;
      setTimeout(() => { copied.value = false; }, 1800);
    }
  } catch (e) {
    copied.value = false;
  }
}

const checklist = computed(() => {
  if (!current.value) return [];
  const c = current.value;
  if (!isOwner.value) {
    return [
      { label: '创建房间', done: true, tab: 'overview' },
      { label: '查看当前探索场景', done: !!sceneMap.value, tab: 'overview' },
      { label: '玩家加入角色动态对象', done: actors.value.some((actor) => actor.kind === 'character'), tab: 'actors' },
      { label: '开始 / 进行战斗遭遇', done: !!c.activeEncounter || !!c.setupEncounter || c.room?.mode === 'combat', tab: 'battle' },
      { label: '短休 / 长休', done: rests.value.length > 0, tab: 'rest' },
    ];
  }
  const settled = rewards.value.some((reward) => reward && reward.status === 'settled');
  const resting = rests.value.length > 0;
  return [
    { label: '创建房间', done: true, tab: 'overview' },
    { label: '上传并选择探索地图', done: !!sceneMap.value, tab: 'maps' },
    { label: '玩家加入角色动态对象', done: actors.value.some((actor) => actor.kind === 'character'), tab: 'actors' },
    { label: '维护怪物预设', done: monsters.value.length > 0, tab: 'monsters' },
    { label: '开始 / 进行战斗遭遇', done: !!c.activeEncounter || !!c.setupEncounter || c.room?.mode === 'combat', tab: 'battle' },
    { label: '胜利后结算奖励', done: settled, tab: 'rewards' },
    { label: '短休 / 长休', done: resting, tab: 'rest' },
  ];
});
</script>

<template>
  <div v-if="current && room" class="adv-tab-pane">
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>探索场景</h2>
          <p class="adv-hint">房主选择的当前探索地图会持续展示，进入战斗后仍保留。</p>
        </div>
        <button v-if="isOwner" type="button" class="adv-btn ghost small" @click="emit('navigate', 'maps')">
          管理地图
        </button>
      </div>

      <div v-if="sceneMap" class="adv-scene-wrap">
        <img
          v-if="mapImages.urls[sceneMap.id]"
          class="adv-scene-image"
          :src="mapImages.urls[sceneMap.id]"
          :alt="sceneMap.name || '当前探索场景'"
        />
        <div v-else class="adv-map-placeholder large">
          {{ mapImages.loading[sceneMap.id] ? '正在加载探索地图图片…' : (mapImages.errors[sceneMap.id] || '地图图片不可用') }}
        </div>
        <div class="adv-map-caption">
          <b>{{ sceneMap.name || '当前探索场景' }}</b>
          <span>{{ sceneMap.mimeType }} · 场景地图 · 无网格</span>
        </div>
      </div>
      <div v-else class="adv-state-box adv-empty">
        <strong>尚未选择探索地图</strong>
        <span>{{ isOwner ? '前往「地图」上传 scene 地图并设为当前探索场景。' : '房主尚未设置当前探索场景，请稍后再来查看。' }}</span>
        <button v-if="isOwner" type="button" class="adv-btn primary small" @click="emit('navigate', 'maps')">前往地图管理</button>
      </div>
    </section>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>房间概况</h2>
          <p class="adv-hint">当前快照 revision {{ room.revision }} · 更新时间 {{ formatDateText(room.updatedAt) }}</p>
        </div>
        <span class="adv-badge" :class="room.mode === 'combat' ? 'adv-badge-danger' : 'adv-badge-ok'">
          {{ room.mode === 'combat' ? '战斗模式' : '探索模式' }}
        </span>
      </div>

      <div class="adv-stat-grid">
        <div><span>房间时间</span><b>{{ roomClockLabel(room.clockMinutes) }}</b><small>{{ room.clockMinutes }} 分钟</small></div>
        <div><span>成员</span><b>{{ members.length }} 人</b><small>房主：{{ owner ? owner.username : '—' }}</small></div>
        <div><span>动态对象</span><b>{{ actors.length }} 个</b><small>角色 {{ actors.filter((a) => a.kind === 'character').length }} / 怪物 {{ actors.filter((a) => a.kind === 'monster').length }}</small></div>
        <div v-if="isOwner"><span>怪物预设 / 地图</span><b>{{ monsters.length }} / {{ maps.length }}</b><small>场景、战斗地图与怪物模板</small></div>
        <div v-else><span>当前探索场景</span><b>{{ sceneMap ? (sceneMap.name || '已设置') : '未设置' }}</b><small>{{ sceneMap?.mimeType || '由房主选择场景地图' }}</small></div>
        <div>
          <span>当前遭遇</span>
          <b>{{ current.activeEncounter ? current.activeEncounter.name : (current.setupEncounter ? `${current.setupEncounter.name} · 初始化中` : '无') }}</b>
          <small>{{ current.activeEncounter ? `第 ${current.activeEncounter.round} 轮` : (current.setupEncounter ? '战斗初始化草稿 · 仅房主可见' : '探索中可休息、推进时间') }}</small>
        </div>
        <div v-if="isOwner"><span>奖励账目</span><b>{{ rewards.length }} 笔</b><small>待处理 {{ rewards.filter((r) => r && r.status === 'pending').length }} 笔</small></div>
        <div v-else><span>角色卡同步</span><b>{{ allowCharacterSync ? '已开启' : '未开启' }}</b><small>世界设置 · 由房主控制</small></div>
      </div>

      <div class="adv-uuid-box">
        <span>房间 UUID：<code>{{ room.id }}</code></span>
        <button type="button" class="adv-btn ghost small" @click="copyRoomId">{{ copied ? '已复制' : '复制邀请 UUID' }}</button>
      </div>
    </section>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>基本冒险流程</h2>
          <p class="adv-hint">按顺序完成核心环节；已完成的步骤会保留勾选。</p>
        </div>
      </div>
      <div class="adv-checklist">
        <button
          v-for="(item, index) in checklist"
          :key="item.label"
          type="button"
          class="adv-checklist-item"
          :class="{ done: item.done }"
          @click="emit('navigate', item.tab)"
        >
          <span class="adv-checklist-index">{{ item.done ? '✓' : index + 1 }}</span>
          <span>{{ item.label }}</span>
          <span class="adv-checklist-go">前往 →</span>
        </button>
      </div>
    </section>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <h2>成员</h2>
        <span class="adv-hint">所有成员可读取房间；房主与对象控制者按权限修改。</span>
      </div>
      <div class="adv-member-list">
        <div v-for="m in members" :key="m.userId" class="adv-member-row">
          <span class="adv-avatar sm">{{ m.username.slice(0, 1).toUpperCase() }}</span>
          <span><b>{{ m.username }}</b> <small>ID {{ m.userId }}</small></span>
          <span class="adv-badge" :class="m.role === 'owner' ? 'adv-badge-accent' : ''">
            {{ m.role === 'owner' ? '房主 / 主持人' : '成员' }}
          </span>
          <span class="adv-hint">{{ formatDateText(m.joinedAt) }} 加入</span>
        </div>
      </div>
    </section>

    <RoomEncounterHistory />
  </div>
</template>
