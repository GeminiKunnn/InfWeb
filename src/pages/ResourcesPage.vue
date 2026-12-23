<script setup>
// 后端资源列表：当前资源按大类目录递归扫描，levels[].name 是等级名，features[].name 是特性名，item 展示 itemKind。
import { computed, onMounted, ref } from 'vue';
import { api } from '../js/backend-api.js';
import {
  describeOp,
  friendlyError,
  ITEM_KIND_LABELS,
  RESOURCE_TYPE_LABELS,
} from '../js/room-utils.js';

const resources = ref([]);
const version = ref('');
const loading = ref(false);
const error = ref('');
const search = ref('');
const typeFilter = ref('all');

const detailResource = ref(null);
const detailLoading = ref(false);
const detailError = ref('');

const typeOptions = computed(() => {
  const found = new Set(resources.value.map((item) => item.type));
  return [...found].map((type) => ({ value: type, label: RESOURCE_TYPE_LABELS[type] || type }));
});

const filteredResources = computed(() => {
  const keyword = search.value.trim().toLowerCase();
  return resources.value.filter((item) => {
    if (typeFilter.value !== 'all' && item.type !== typeFilter.value) return false;
    if (!keyword) return true;
    const haystack = [
      item.id,
      item.name,
      item.type,
      RESOURCE_TYPE_LABELS[item.type] || '',
      item.itemKind || '',
      ...(item.levels || []).flatMap((level) => [
        level.name || '',
        ...(level.features || []).flatMap((feature) => [feature.name || '', feature.id || '']),
      ]),
    ].join(' ').toLowerCase();
    return haystack.includes(keyword);
  });
});

async function loadResources() {
  loading.value = true;
  error.value = '';
  try {
    const result = await api.resources.list();
    resources.value = Array.isArray(result.resources) ? result.resources : [];
    version.value = result.version || '';
  } catch (e) {
    error.value = friendlyError(e);
  } finally {
    loading.value = false;
  }
}

async function openDetail(resource) {
  detailLoading.value = true;
  detailError.value = '';
  try {
    const result = await api.resources.get(resource.id);
    detailResource.value = result.resource;
  } catch (e) {
    detailResource.value = null;
    detailError.value = friendlyError(e);
  } finally {
    detailLoading.value = false;
  }
}

function closeDetail() {
  detailResource.value = null;
  detailError.value = '';
}

function triggerText(feature) {
  if (!feature || !feature.trigger) return '';
  return `trigger.condition: ${feature.trigger.condition || '（未填写）'}`;
}

onMounted(loadResources);
</script>

<template>
  <header class="masthead">
    <h1>资源列表</h1>
    <p class="subtitle">展示后端当前加载的资源结构：等级名称、特性名称、ops 与物品类型。公开接口，无需登录。</p>
  </header>

  <section class="adv-panel">
    <div class="adv-panel-head">
      <div>
        <h2>资源目录 <small>{{ filteredResources.length }} / {{ resources.length }}</small></h2>
        <p class="adv-hint">
          数据来自 <code>GET /api/resources</code>（递归扫描按大类目录组织的资源）。
          <template v-if="version">版本 <code>{{ version }}</code></template>
        </p>
      </div>
      <button type="button" class="adv-btn ghost small" :disabled="loading" @click="loadResources">
        {{ loading ? '加载中…' : '刷新资源' }}
      </button>
    </div>

    <div class="adv-form-grid three">
      <label class="adv-field">
        <span>搜索（名称 / id / 等级名 / 特性名）</span>
        <input v-model="search" class="adv-input" type="search" placeholder="例如：魔术 / 属性提升 / fireball" />
      </label>
      <label class="adv-field">
        <span>资源大类 type</span>
        <select v-model="typeFilter" class="adv-input">
          <option value="all">全部类型</option>
          <option v-for="option in typeOptions" :key="option.value" :value="option.value">
            {{ option.label }}（{{ option.value }}）
          </option>
        </select>
      </label>
      <div class="adv-field adv-field-end">
        <span>当前显示</span>
        <div class="adv-hint">{{ filteredResources.length }} 个资源</div>
      </div>
    </div>

    <p v-if="error" class="adv-alert adv-alert-error">{{ error }}</p>
    <div v-if="loading" class="adv-state-box">正在加载后端资源列表…</div>
    <div v-else-if="!error && !resources.length" class="adv-state-box adv-empty">
      <strong>后端暂未返回资源</strong>
      <span>请确认后端资源目录中存在合法的 .md 资源文件（README.md 会被跳过）。</span>
    </div>
    <div v-else-if="!loading && !filteredResources.length" class="adv-state-box adv-empty">
      <strong>没有匹配的资源</strong>
      <span>尝试清空搜索关键词或切换资源类型。</span>
    </div>
  </section>

  <section v-if="detailLoading || detailError || detailResource" class="adv-panel adv-resource-detail">
    <div class="adv-panel-head">
      <div>
        <span class="adv-eyebrow">资源详情（含正文 prose）</span>
        <h2>{{ detailResource ? detailResource.name : '加载资源正文' }}</h2>
        <p v-if="detailResource" class="adv-hint">
          id {{ detailResource.id }} ·
          {{ RESOURCE_TYPE_LABELS[detailResource.type] || detailResource.type }}
          <template v-if="detailResource.type === 'item'">
            · itemKind {{ detailResource.itemKind }}（{{ ITEM_KIND_LABELS[detailResource.itemKind] || detailResource.itemKind }}）
          </template>
          · levelMax {{ detailResource.levelMax }}
        </p>
      </div>
      <button type="button" class="adv-btn ghost small" @click="closeDetail">关闭详情</button>
    </div>
    <div v-if="detailLoading" class="adv-state-box">正在读取资源详情与正文…</div>
    <p v-else-if="detailError" class="adv-alert adv-alert-error">{{ detailError }}</p>
    <pre v-else-if="detailResource" class="adv-resource-prose">{{ detailResource.prose || '（该资源没有正文）' }}</pre>
  </section>

  <div class="adv-resource-grid">
    <article v-for="resource in filteredResources" :key="resource.id" class="adv-panel adv-resource-card">
      <div class="adv-resource-head">
        <div>
          <div class="adv-resource-title">
            <h2>{{ resource.name }}</h2>
            <span class="adv-badge adv-badge-accent">
              {{ RESOURCE_TYPE_LABELS[resource.type] || resource.type }} · {{ resource.type }}
            </span>
            <span v-if="resource.type === 'item'" class="adv-badge adv-badge-warn">
              itemKind: {{ resource.itemKind }} · {{ ITEM_KIND_LABELS[resource.itemKind] || resource.itemKind }}
            </span>
          </div>
          <p class="adv-hint">id {{ resource.id }} · levelMax {{ resource.levelMax }} · 共 {{ (resource.levels || []).length }} 个等级</p>
        </div>
        <button type="button" class="adv-btn ghost small" @click="openDetail(resource)">查看正文</button>
      </div>

      <div v-if="!(resource.levels || []).length" class="adv-hint">没有等级内容。</div>
      <div v-for="level in resource.levels" :key="level.level" class="adv-resource-level">
        <div class="adv-resource-level-head">
          <span class="adv-resource-level-tag">Lv.{{ level.level }}</span>
          <b>{{ level.name || `（未命名等级 ${level.level}）` }}</b>
          <span v-if="level.name" class="adv-hint">等级名 levels[].name</span>
        </div>
        <div v-for="feature in level.features" :key="feature.id" class="adv-resource-feature">
          <div class="adv-resource-feature-head">
            <b>{{ feature.name }}</b>
            <code>{{ feature.id }}</code>
            <span v-if="feature.trigger" class="adv-badge">触发：{{ triggerText(feature) }}</span>
          </div>
          <div v-if="!(feature.ops || []).length" class="adv-hint">该特性暂未配置 ops（仅描述性规则）。</div>
          <div v-else class="adv-op-list">
            <div v-for="(op, index) in feature.ops" :key="index" class="adv-op-row">
              <code>{{ op.op }}</code>
              <span>{{ describeOp(op) }}</span>
              <span v-if="op.onTrigger" class="adv-badge adv-badge-warn">onTrigger</span>
            </div>
          </div>
        </div>
      </div>
    </article>
  </div>
</template>
