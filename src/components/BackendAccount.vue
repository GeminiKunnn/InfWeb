<script setup>
import { ref } from 'vue';
import { LOCAL_AUTH_BYPASS, backend, loadRooms, login, logout, register, updateApiBase } from '../js/room-store.js';
import { friendlyError } from '../js/room-utils.js';
import { resetMockState } from '../mock-backend/index.js';

const emit = defineEmits(['authenticated']);

const mode = ref('login');
const username = ref('');
const password = ref('');
const authError = ref('');
const authLoading = ref(false);
const baseDraft = ref(backend.apiBase);
const baseSaved = ref(false);

function switchMode(next) {
  mode.value = next;
  authError.value = '';
}

async function submitAuth() {
  authError.value = '';
  const name = username.value.trim();
  // 临时本地登录：不再按后端注册校验拦截，提交即认定为登录成功。
  if (!LOCAL_AUTH_BYPASS) {
    if (!/^[A-Za-z0-9_]{3,32}$/.test(name)) {
      authError.value = '用户名需为 3–32 位字母、数字或下划线。';
      return;
    }
    if (password.value.length < 6) {
      authError.value = '密码至少需要 6 位。';
      return;
    }
  }
  authLoading.value = true;
  try {
    const result = mode.value === 'login'
      ? await login(name, password.value)
      : await register(name, password.value);
    password.value = '';
    emit('authenticated', result.user);
  } catch (e) {
    authError.value = friendlyError(e);
  } finally {
    authLoading.value = false;
  }
}

function saveBase() {
  const next = baseDraft.value.trim();
  if (!/^https?:\/\/[^\s]+$/i.test(next)) {
    authError.value = '后端地址需以 http:// 或 https:// 开头，例如 http://127.0.0.1:3000';
    return;
  }
  updateApiBase(next);
  baseDraft.value = backend.apiBase;
  baseSaved.value = true;
  setTimeout(() => { baseSaved.value = false; }, 2000);
}

function signOut() {
  logout();
}

async function resetDemo() {
  resetMockState();
  await loadRooms();
}
</script>

<template>
  <section class="adv-panel adv-account">
    <div class="adv-panel-head">
      <div>
        <h2>后端账号</h2>
        <p class="adv-hint">冒险房间、资源与战斗结算由后端保存，需要登录后使用。</p>
      </div>
      <span v-if="backend.token && backend.user" class="adv-badge adv-badge-ok">
        已登录 · {{ backend.user.username }}
      </span>
      <span v-else class="adv-badge">未登录</span>
    </div>

    <p class="adv-alert adv-alert-info">
      纯前端演示模式（display 分支）：已内置本地模拟后端与示例房间 / 资源数据，无需启动后端即可体验，所有改动仅保存在当前浏览器。
    </p>
    <p v-if="backend.notice" class="adv-alert adv-alert-info">{{ backend.notice }}</p>

    <template v-if="!backend.token || !backend.user">
      <div class="adv-segmented" role="tablist" aria-label="登录或注册">
        <button
          type="button"
          class="adv-seg-btn"
          :class="{ active: mode === 'login' }"
          @click="switchMode('login')"
        >登录</button>
        <button
          type="button"
          class="adv-seg-btn"
          :class="{ active: mode === 'register' }"
          @click="switchMode('register')"
        >注册</button>
      </div>

      <form class="adv-form adv-account-form" @submit.prevent="submitAuth">
        <label class="adv-field">
          <span>用户名</span>
          <input
            v-model="username"
            class="adv-input"
            type="text"
            name="username"
            autocomplete="username"
            placeholder="3–32 位字母 / 数字 / 下划线"
            maxlength="32"
          />
        </label>
        <label class="adv-field">
          <span>密码</span>
          <input
            v-model="password"
            class="adv-input"
            type="password"
            name="password"
            :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
            placeholder="至少 6 位"
          />
        </label>
        <button type="submit" class="adv-btn primary" :disabled="authLoading">
          {{ authLoading ? '请稍候…' : (mode === 'login' ? (LOCAL_AUTH_BYPASS ? '直接登录' : '登录并连接后端') : '注册并登录') }}
        </button>
      </form>
      <p v-if="authError" class="adv-alert adv-alert-error">{{ authError }}</p>
    </template>

    <div v-else class="adv-account-session">
      <span>当前用户：<b>{{ backend.user.username }}</b>（用户 ID {{ backend.user.id }}）</span>
      <div style="display:flex;gap:8px;align-items:center;">
        <button type="button" class="adv-btn ghost small" @click="resetDemo">重置演示数据</button>
        <button type="button" class="adv-btn ghost small" @click="signOut">退出登录</button>
      </div>
    </div>

    <details class="adv-backend-settings">
      <summary>后端地址设置</summary>
      <div class="adv-inline-form">
        <input
          v-model="baseDraft"
          class="adv-input"
          type="url"
          placeholder="http://127.0.0.1:3000"
          aria-label="后端服务地址"
        />
        <button type="button" class="adv-btn ghost small" @click="saveBase">保存地址</button>
        <span v-if="baseSaved" class="adv-hint">已保存</span>
      </div>
      <p class="adv-hint">默认连接 http://127.0.0.1:3000；如后端部署在其他地址，请在此修改。</p>
    </details>
  </section>
</template>
