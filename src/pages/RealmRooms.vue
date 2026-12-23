<script setup>
// 轮回之境 · 冒险房间列表：真实读取后端房间，支持创建与凭 UUID 加入。
import { onMounted, ref, watch } from 'vue';
import { useApp } from '../composables/useApp';
import BackendAccount from '../components/BackendAccount.vue';
import {
  backend,
  clearMessages,
  createRoom,
  joinRoom,
  loadRooms,
  openRoom,
  roomState,
} from '../js/room-store.js';
import { formatDateText } from '../js/room-utils.js';

const { go } = useApp();

const showCreate = ref(false);
const createForm = ref({ name: '', description: '' });
const joinId = ref('');
const createLoading = ref(false);
const joinLoading = ref(false);
const openingId = ref('');
const localError = ref('');

onMounted(() => {
  if (backend.token) loadRooms();
});

watch(() => backend.token, (token, previous) => {
  if (!token) {
    roomState.list = [];
    return;
  }
  // 临时登录：占位 token 自动升级为后端真实 token 时，当前 loadRooms 正在继续，
  // 无需重复再加载一次；普通登录（空 token → 新 token）仍照常触发。
  if (previous) return;
  loadRooms();
});

function resetLocalError() {
  localError.value = '';
  clearMessages();
}

async function submitCreate() {
  resetLocalError();
  const name = createForm.value.name.trim();
  if (!name) {
    localError.value = '请输入房间名称。';
    return;
  }
  createLoading.value = true;
  try {
    const snapshot = await createRoom({ name, description: createForm.value.description.trim() });
    if (snapshot) {
      createForm.value = { name: '', description: '' };
      showCreate.value = false;
      go('realm-combat');
    }
  } finally {
    createLoading.value = false;
  }
}

async function submitJoin() {
  resetLocalError();
  const id = joinId.value.trim();
  if (!id) {
    localError.value = '请输入房间 UUID。';
    return;
  }
  joinLoading.value = true;
  try {
    const snapshot = await joinRoom(id);
    if (snapshot) {
      joinId.value = '';
      go('realm-combat');
    }
  } finally {
    joinLoading.value = false;
  }
}

async function openExisting(id) {
  resetLocalError();
  openingId.value = id;
  try {
    const snapshot = await openRoom(id);
    if (snapshot) go('realm-combat');
  } finally {
    openingId.value = '';
  }
}

function refreshList() {
  resetLocalError();
  loadRooms();
}

function roleLabel(role) {
  return role === 'owner' ? '房主 / 主持人' : '成员';
}

function modeLabel(mode) {
  return mode === 'combat' ? '战斗中' : '探索中';
}

function readableError() {
  return localError.value || roomState.error || roomState.listError || '';
}
</script>

<template>
  <header class="masthead">
    <h1>轮回之境 · 冒险房间</h1>
    <p class="subtitle">创建或加入冒险世界，在探索地图与战斗网格之间推进故事。</p>
  </header>

  <BackendAccount />

  <section v-if="!backend.token || !backend.user" class="adv-panel adv-login-hint">
    <h2>登录后开始冒险</h2>
    <p class="adv-hint">使用上方后端账号登录，即可创建房间、上传地图、加入角色卡并进行战斗结算。</p>
  </section>

  <template v-else>
    <p v-if="readableError()" class="adv-alert adv-alert-error">{{ readableError() }}</p>
    <p v-else-if="roomState.notice" class="adv-alert adv-alert-info">{{ roomState.notice }}</p>
    <p v-if="roomState.conflict" class="adv-alert adv-alert-warn">{{ roomState.conflict.message }}</p>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>我的房间</h2>
          <p class="adv-hint">你加入或拥有的冒险世界，共 {{ roomState.list.length }} 个。</p>
        </div>
        <div class="adv-actions">
          <button type="button" class="adv-btn ghost small" :disabled="roomState.listLoading" @click="refreshList">
            {{ roomState.listLoading ? '刷新中…' : '刷新列表' }}
          </button>
          <button type="button" class="adv-btn primary small" @click="showCreate = !showCreate">
            {{ showCreate ? '收起创建表单' : '+ 新建房间' }}
          </button>
        </div>
      </div>

      <form v-if="showCreate" class="adv-form adv-create-form" @submit.prevent="submitCreate">
        <div class="adv-form-grid two">
          <label class="adv-field">
            <span>房间名称 *</span>
            <input v-model="createForm.name" class="adv-input" type="text" maxlength="120" placeholder="例如：艾瑟兰大陆" />
          </label>
          <label class="adv-field">
            <span>房间说明</span>
            <input v-model="createForm.description" class="adv-input" type="text" placeholder="世界观、战役或房间用途（可选）" />
          </label>
        </div>
        <div class="adv-actions">
          <button type="submit" class="adv-btn primary" :disabled="createLoading">
            {{ createLoading ? '创建中…' : '创建并进入房间' }}
          </button>
          <span class="adv-hint">创建者自动成为房主 / 主持人。</span>
        </div>
      </form>

      <div v-if="roomState.listLoading" class="adv-state-box">正在加载房间列表…</div>
      <div v-else-if="roomState.listError" class="adv-alert adv-alert-error">
        {{ roomState.listError }}
        <button type="button" class="adv-btn ghost small" @click="refreshList">重试</button>
      </div>
      <div v-else-if="!roomState.list.length" class="adv-state-box adv-empty">
        <strong>还没有房间</strong>
        <span>点击「新建房间」创建一个冒险世界，或使用下方 UUID 加入朋友的房间。</span>
      </div>

      <div v-else class="char-grid realm-rooms-grid adv-room-grid">
        <button
          v-for="r in roomState.list"
          :key="r.id"
          type="button"
          class="char-card realm-room-card"
          :class="{ 'realm-room-running': r.mode === 'combat' }"
          :disabled="openingId === r.id"
          @click="openExisting(r.id)"
        >
          <span v-if="r.mode === 'combat'" class="realm-room-badge">战斗中</span>
          <span class="char-avatar">{{ (r.name || '房').slice(0, 1) }}</span>
          <span class="char-card-name">{{ r.name }}</span>
          <span class="char-card-desc">{{ r.description || '（无房间说明）' }}</span>

          <div class="char-card-stats">
            <div class="char-card-stat">
              <span class="char-card-k">你的身份</span>
              <span class="char-card-v">{{ roleLabel(r.role) }}</span>
            </div>
            <div class="char-card-stat">
              <span class="char-card-k">当前模式</span>
              <span class="char-card-v">{{ modeLabel(r.mode) }}</span>
            </div>
            <div class="char-card-stat">
              <span class="char-card-k">revision / 更新时间</span>
              <span class="char-card-v">v{{ r.revision }} · {{ formatDateText(r.updatedAt) }}</span>
            </div>
          </div>

          <span class="char-open">{{ openingId === r.id ? '打开中…' : '进入房间 →' }}</span>
        </button>
      </div>
    </section>

    <section class="adv-panel adv-join-panel">
      <div class="adv-panel-head">
        <div>
          <h2>凭 UUID 加入房间</h2>
          <p class="adv-hint">向房主索取房间 UUID（房间设置页可复制），加入后即可查看房间快照并添加自己的角色卡。</p>
        </div>
      </div>
      <form class="adv-inline-form" @submit.prevent="submitJoin">
        <input
          v-model="joinId"
          class="adv-input adv-uuid-input"
          type="text"
          placeholder="例如：550e8400-e29b-41d4-a716-446655440000"
          aria-label="房间 UUID"
        />
        <button type="submit" class="adv-btn primary" :disabled="joinLoading">
          {{ joinLoading ? '加入中…' : '加入房间' }}
        </button>
      </form>
    </section>
  </template>
</template>
