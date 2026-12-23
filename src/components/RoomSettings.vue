<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { backend, deleteCurrentRoom, leaveCurrentRoom, mutateRoom, roomState } from '../js/room-store.js';
import { api } from '../js/backend-api.js';
import { roomClockLabel } from '../js/room-utils.js';

const emit = defineEmits(['left']);

const current = computed(() => roomState.current);
const room = computed(() => current.value && current.value.room);
const isOwner = computed(() => !!(
  current.value && backend.user && room.value && room.value.ownerUserId === backend.user.id
));
const allowCharacterSync = computed(() => room.value?.settings?.allowCharacterSync === true);

const localError = ref('');
const form = reactive({ name: '', description: '' });
const copied = ref(false);
const leaving = ref(false);

watch(() => room.value && room.value.id, () => {
  if (!room.value) return;
  form.name = room.value.name || '';
  form.description = room.value.description || '';
  localError.value = '';
}, { immediate: true });

async function copyRoomId() {
  localError.value = '';
  if (!room.value) return;
  try {
    if (!navigator.clipboard || !navigator.clipboard.writeText) {
      throw new Error('当前浏览器不支持剪贴板 API');
    }
    await navigator.clipboard.writeText(room.value.id);
    copied.value = true;
    setTimeout(() => { copied.value = false; }, 1800);
  } catch (e) {
    localError.value = `复制失败，请手动选择房间 UUID：${room.value.id}`;
  }
}

async function saveRoom() {
  localError.value = '';
  if (!isOwner.value) return;
  if (!form.name.trim()) {
    localError.value = '房间名称不能为空。';
    return;
  }
  await mutateRoom('修改房间信息', ({ revision, roomId }) => (
    api.rooms.update(roomId, {
      revision,
      name: form.name.trim(),
      description: form.description,
    })
  ), { successMessage: '房间名称 / 说明已更新。' });
}

async function toggleCharacterSync() {
  localError.value = '';
  if (!isOwner.value) return;
  const next = !allowCharacterSync.value;
  await mutateRoom('修改世界设置', ({ revision, roomId }) => (
    api.rooms.updateSettings(roomId, {
      revision,
      settings: { allowCharacterSync: next },
    })
  ), { successMessage: next ? '已开启角色卡同步。' : '已关闭角色卡同步。' });
}

async function leaveRoom() {
  localError.value = '';
  if (!window.confirm('确定退出当前房间吗？普通成员退出后，其角色动态对象仍留在冒险世界中。')) return;
  leaving.value = true;
  try {
    const ok = await leaveCurrentRoom();
    if (ok) emit('left');
  } finally {
    leaving.value = false;
  }
}

async function deleteRoom() {
  localError.value = '';
  if (!window.confirm('确定删除整个房间吗？该操作不可恢复，房间内的地图、怪物预设、角色动态对象与遭遇记录都会删除。')) return;
  leaving.value = true;
  try {
    const ok = await deleteCurrentRoom();
    if (ok) emit('left');
  } finally {
    leaving.value = false;
  }
}
</script>

<template>
  <div v-if="current && room" class="adv-tab-pane">
    <p v-if="localError" class="adv-alert adv-alert-error">{{ localError }}</p>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>房间设置</h2>
          <p class="adv-hint">
            房间 UUID：<code>{{ room.id }}</code> · 主人用户 ID {{ room.ownerUserId }} ·
            当前 revision {{ room.revision }} · 房间时间 {{ roomClockLabel(room.clockMinutes) }}
          </p>
        </div>
        <button type="button" class="adv-btn ghost small" @click="copyRoomId">{{ copied ? '已复制 UUID' : '复制邀请 UUID' }}</button>
      </div>

      <form class="adv-form" @submit.prevent="saveRoom">
        <div class="adv-form-grid two">
          <label class="adv-field">
            <span>房间名称 *</span>
            <input v-model="form.name" class="adv-input" type="text" :disabled="!isOwner" maxlength="120" />
          </label>
          <label class="adv-field">
            <span>房间说明</span>
            <input v-model="form.description" class="adv-input" type="text" :disabled="!isOwner" />
          </label>
        </div>
        <div class="adv-actions">
          <button type="submit" class="adv-btn primary" :disabled="!isOwner || roomState.busy">
            {{ roomState.busy ? '保存中…' : '保存房间信息' }}
          </button>
          <span v-if="!isOwner" class="adv-hint">只有房主可以修改房间名称 / 说明、世界设置、地图、怪物预设、遭遇、休息与奖励结算。</span>
        </div>
      </form>
    </section>

    <section class="adv-panel adv-world-settings-panel">
      <div class="adv-panel-head">
        <div>
          <h2>世界设置 / 角色卡同步</h2>
          <p class="adv-hint">
            控制玩家是否可以把最新角色卡数据同步到自己的房间动态对象；默认关闭，所有成员可见，仅房主可修改。
          </p>
        </div>
        <span class="adv-badge" :class="allowCharacterSync ? 'adv-badge-ok' : ''">
          {{ allowCharacterSync ? '已开启' : '已关闭' }}
        </span>
      </div>
      <div class="adv-sync-setting-row">
        <div>
          <b>允许玩家同步角色卡</b>
          <p class="adv-hint">
            开启后，玩家角色卡的控制者可在「角色动态」中手动同步。同步会刷新最大生命、意志力、护甲、先攻、移动、攻击与能量池上限，并保留当前伤害、Buff、属性伤害和自定义外观名称。NPC 不使用玩家同步入口。
          </p>
          <p v-if="!isOwner && !allowCharacterSync" class="adv-hint adv-text-warn">
            房主尚未开启角色卡同步，当前只能查看角色状态，无法同步最新角色卡。
          </p>
        </div>
        <button
          v-if="isOwner"
          type="button"
          role="switch"
          class="adv-switch"
          :class="{ on: allowCharacterSync }"
          :aria-checked="allowCharacterSync"
          aria-label="允许玩家同步角色卡"
          :disabled="roomState.busy"
          @click="toggleCharacterSync"
        >
          <span class="adv-switch-track"><span class="adv-switch-thumb"></span></span>
          <span>{{ allowCharacterSync ? '已开启' : '已关闭' }}</span>
        </button>
        <span v-else class="adv-switch-readonly">
          <span class="adv-badge" :class="allowCharacterSync ? 'adv-badge-ok' : ''">
            {{ allowCharacterSync ? '已开启' : '已关闭' }}
          </span>
          <span class="adv-hint">普通成员只读 · 仅房主可修改</span>
        </span>
      </div>
    </section>

    <section class="adv-panel adv-permissions-panel">
      <div class="adv-panel-head"><h2>当前权限说明</h2></div>
      <ul class="adv-help-list">
        <li>所有成员可读取房间快照与房间设置；非成员访问返回 404。</li>
        <li>房主（主持人）：修改房间与世界设置、上传 / 改名 / 删除地图、选择探索场景、维护怪物预设、开始 / 结束遭遇、投先攻、推进回合、开启休息、确认 / 结算奖励；通过加入入口添加的角色卡均为 NPC，可添加多个。</li>
        <li>成员：每个房间最多控制一张玩家角色卡，可修改自己控制的角色对象与状态 / effects，并在战斗中操作自己控制的参战角色（放置 / 移动 / 自动攻击）。地图库存、怪物预设、奖励账目与能力 OP 仅房主可访问。</li>
        <li>角色卡同步默认关闭；房主开启后，玩家角色卡的控制者可在「角色动态」中手动同步最新角色卡数值。NPC 不使用玩家同步入口。</li>
        <li>房主也可以操作所有角色与怪物单位。怪物动态对象的控制者是房主。</li>
        <li>所有状态修改携带当前 revision；冲突会刷新最新快照并提示核对后重试，不会盲目重放请求。</li>
      </ul>
    </section>

    <section class="adv-panel adv-danger-panel">
      <div class="adv-panel-head">
        <div>
          <h2>离开 / 删除房间</h2>
          <p class="adv-hint">
            {{ isOwner ? '房主不能直接退出，只能删除整个房间。' : '退出后你不再是成员；你的角色动态对象会留在冒险世界中，由主持人继续管理。' }}
          </p>
        </div>
      </div>
      <div class="adv-actions">
        <button
          v-if="!isOwner"
          type="button"
          class="adv-btn danger-ghost"
          :disabled="roomState.busy || leaving"
          @click="leaveRoom"
        >{{ leaving ? '退出中…' : '退出当前房间' }}</button>
        <button
          v-if="isOwner"
          type="button"
          class="adv-btn danger"
          :disabled="roomState.busy || leaving"
          @click="deleteRoom"
        >{{ leaving ? '删除中…' : '删除整个房间' }}</button>
      </div>
    </section>
  </div>
</template>
