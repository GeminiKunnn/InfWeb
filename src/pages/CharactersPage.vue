<script setup>
import { computed, onMounted, ref } from 'vue';
import { api, getAuthToken } from '../js/backend-api.js';
import { placeholderCharacters } from '../js/pages.js';
import { openImportDialog } from '../js/new-character.js';
import { appState } from '../js/state.js';
import { useApp } from '../composables/useApp';
import { formatDateText, friendlyError } from '../js/room-utils.js';

const { go, setActiveChar } = useApp();

const cloudChars = ref([]);
const loading = ref(false);
const error = ref('');
const isLoggedIn = computed(() => Boolean(getAuthToken()));
const demoChars = placeholderCharacters();

async function loadCloudCharacters() {
  if (!getAuthToken()) {
    cloudChars.value = [];
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    const res = await api.characters.list();
    cloudChars.value = Array.isArray(res?.characters) ? res.characters : [];
  } catch (e) {
    error.value = friendlyError(e);
  } finally {
    loading.value = false;
  }
}

function openCloudRow(characterId) {
  appState.activeChar = characterId;
  setActiveChar(characterId);
  go('character');
}

function openDemoRow() {
  appState.activeChar = null;
  setActiveChar(null);
  go('character');
}

function newCharacter() {
  go('new-character');
}

function openImport() {
  openImportDialog();
}

onMounted(loadCloudCharacters);
</script>

<template>
  <header class="masthead">
    <h1>角色管理</h1>
    <p class="subtitle">
      <template v-if="isLoggedIn">从云端角色库打开角色卡进行编辑、装备穿脱与资源兑换，或新建/导入角色。</template>
      <template v-else>选择要打开的角色卡，或登录后管理云端角色卡。</template>
    </p>
  </header>

  <section v-if="isLoggedIn" class="adv-panel" style="margin-bottom: 16px;">
    <div class="adv-panel-head">
      <div>
        <h2>云端角色卡 <small>{{ cloudChars.length }} 张</small></h2>
        <p class="adv-hint">数据来自 <code>GET /api/characters</code>，点击卡片即可打开并在线保存或穿脱装备。</p>
      </div>
      <button type="button" class="adv-btn ghost small" :disabled="loading" @click="loadCloudCharacters">
        {{ loading ? '刷新中…' : '刷新列表' }}
      </button>
    </div>

    <p v-if="error" class="adv-alert adv-alert-error">{{ error }}</p>
    <div v-if="loading && !cloudChars.length" class="adv-state-box">正在加载云端角色卡…</div>
    <div v-else-if="!cloudChars.length" class="adv-state-box adv-empty">
      <strong>当前账号还没有云端角色卡</strong>
      <span>可点击右下角「+」新建角色，或点击「⬇」导入现有 .infchar 角色卡。</span>
    </div>
    <div v-else class="char-grid">
      <button
        v-for="c in cloudChars"
        :key="c.characterId"
        type="button"
        class="char-card"
        @click="openCloudRow(c.characterId)"
      >
        <span class="char-avatar">{{ (c.name || '角').slice(-1) }}</span>
        <span class="char-card-name">{{ c.name || '未命名角色' }}</span>
        <span class="char-card-desc">云端角色卡 · rev {{ c.revision }}</span>

        <div class="char-card-stats">
          <div class="char-card-stat">
            <span class="char-card-k">角色 ID</span>
            <span class="char-card-v">{{ c.characterId.slice(0, 8) }}</span>
          </div>
          <div class="char-card-stat">
            <span class="char-card-k">更新时间</span>
            <span class="char-card-v">{{ formatDateText(c.updatedAt) }}</span>
          </div>
        </div>

        <span class="char-open">打开云端角色卡 →</span>
      </button>
    </div>
  </section>

  <template v-if="!isLoggedIn">
    <div class="char-grid">
      <button v-for="c in demoChars" :key="c.id" type="button" class="char-card" @click="openDemoRow()">
        <span class="char-avatar">{{ c.name.slice(-1) }}</span>
        <span class="char-card-name">{{ c.name }}</span>
        <span class="char-card-desc">本地示例角色卡</span>

        <div class="char-card-stats">
          <div class="char-card-stat">
            <span class="char-card-k">总资源</span>
            <span class="char-card-v">{{ c.resource }}</span>
          </div>
          <div class="char-card-stat">
            <span class="char-card-k">生命值</span>
            <span class="char-card-v">{{ c.hp }}</span>
          </div>
          <div class="char-card-stat">
            <span class="char-card-k">归属房间</span>
            <span class="char-card-v">{{ c.room }}</span>
          </div>
        </div>

        <span class="char-open">点击查看 →</span>
      </button>
    </div>
    <div class="char-empty-note">（未登录时显示本地示例角色卡；登录后端账号后可管理云端角色卡）</div>
  </template>

  <!-- 右下角悬浮：导入 + 新建 -->
  <button type="button" class="fab fab-import" title="导入角色卡" aria-label="导入角色卡" @click="openImport">
    <span class="fab-import-icon">⬇</span>
  </button>
  <button type="button" class="fab" title="新建角色" aria-label="新建角色" @click="newCharacter">
    <span class="fab-plus">+</span>
  </button>
</template>
