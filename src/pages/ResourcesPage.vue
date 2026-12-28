<script setup>
// 资源列表与页内详情视图：顶部大类按钮对应 resources/ 下全部目录（含 Buff），
// 目录仅展示标题与关键元信息，点击后在页内切换详情 div 渲染解析后的 Markdown 正文，
// 返回目录时恢复进入前的分类、搜索与滚动位置。
import { computed, nextTick, onMounted, ref } from 'vue';
import { api } from '../js/backend-api.js';
import { renderMarkdownHtml } from '../js/rules.js';
import {
  BUFF_PERSISTENCE_LABELS,
  describeOp,
  formatResourcePrice,
  formatResourceRank,
  friendlyError,
  ITEM_KIND_LABELS,
  RESOURCE_CATEGORY_BUTTONS,
  RESOURCE_TYPE_LABELS,
} from '../js/room-utils.js';

const resources = ref([]);
const buffs = ref([]);
const skillTrees = ref([]);
const version = ref('');
const loading = ref(false);
const error = ref('');
const search = ref('');
const activeCategory = ref('all');

// 页内详情状态（不跳转路由）与进入前的滚动位置
const selectedItem = ref(null); // { id, type, ... } 列表项快照或加载后的完整详情
const detailStack = ref([]); // 支持从血统详情点入技能树节点再逐级返回
const detailLoading = ref(false);
const detailError = ref('');
const selectedSkillTree = ref(null); // { skillTree, skills }
const skillTreeLoading = ref(false);
const skillTreeError = ref('');
const savedScroll = ref({ windowY: 0, contentY: 0 });

const skillTreeById = computed(() => {
  const map = new Map();
  for (const tree of skillTrees.value) {
    map.set(tree.id, tree);
  }
  return map;
});

function skillTreeLabel(treeId) {
  if (!treeId) return '';
  return skillTreeById.value.get(treeId)?.name || treeId;
}

const allEntries = computed(() => [
  ...resources.value,
  ...buffs.value,
]);

const categoryCounts = computed(() => {
  const counts = { all: allEntries.value.length };
  for (const cat of RESOURCE_CATEGORY_BUTTONS) {
    if (cat.value !== 'all') counts[cat.value] = 0;
  }
  for (const entry of allEntries.value) {
    counts[entry.type] = (counts[entry.type] || 0) + 1;
  }
  return counts;
});

const filteredEntries = computed(() => {
  const keyword = search.value.trim().toLowerCase();
  return allEntries.value.filter((item) => {
    if (activeCategory.value !== 'all' && item.type !== activeCategory.value) return false;
    if (!keyword) return true;
    const haystack = [
      item.id,
      item.name,
      item.type,
      RESOURCE_TYPE_LABELS[item.type] || '',
      item.essence || '',
      formatResourceRank(item),
      formatResourcePrice(item),
      item.prerequisite || '',
      item.summary || '',
      item.note || '',
      ...(Array.isArray(item.tags) ? item.tags : []),
      item.itemKind || '',
      ...(item.levels || []).flatMap((level) => [
        level.name || '',
        level.price || '',
        ...(level.features || []).flatMap((feature) => [feature.name || '', feature.id || '']),
      ]),
      ...(item.features || []).flatMap((feature) => [feature.name || '', feature.id || '']),
    ].join(' ').toLowerCase();
    return haystack.includes(keyword);
  });
});

const renderedProseHtml = computed(() => {
  const prose = selectedItem.value && selectedItem.value.prose;
  if (!prose) return '';
  return renderMarkdownHtml(prose);
});

function getContentScroller() {
  if (typeof document === 'undefined') return null;
  return document.getElementById('content');
}

function captureScrollPosition() {
  const scroller = getContentScroller();
  savedScroll.value = {
    windowY: typeof window !== 'undefined' ? (window.scrollY || 0) : 0,
    contentY: scroller ? scroller.scrollTop : 0,
  };
}

function scrollToTop() {
  const scroller = getContentScroller();
  if (scroller) scroller.scrollTop = 0;
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }
}

function restoreScrollPosition() {
  const { windowY, contentY } = savedScroll.value;
  const scroller = getContentScroller();
  if (scroller) scroller.scrollTop = contentY;
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: windowY, behavior: 'instant' in window ? 'instant' : 'auto' });
  }
}

async function loadResources() {
  loading.value = true;
  error.value = '';
  try {
    const [resResult, buffResult, treeResult] = await Promise.all([
      api.resources.list(),
      api.resources.buffs().catch(() => null),
      api.resources.skillTrees().catch(() => null),
    ]);
    if (resResult) {
      resources.value = Array.isArray(resResult.resources) ? resResult.resources : [];
      version.value = resResult.version || '';
    }
    if (buffResult) {
      buffs.value = Array.isArray(buffResult.buffs) ? buffResult.buffs : [];
      if (!version.value && buffResult.version) version.value = buffResult.version;
    }
    if (treeResult) {
      skillTrees.value = Array.isArray(treeResult.skillTrees) ? treeResult.skillTrees : [];
    }
  } catch (e) {
    error.value = friendlyError(e);
  } finally {
    loading.value = false;
  }
}

async function loadSkillTreeForItem(item) {
  selectedSkillTree.value = null;
  skillTreeError.value = '';
  if (!item || !item.skillTree || item.type === 'skill' || item.type === 'buff') return;
  skillTreeLoading.value = true;
  try {
    const res = await api.resources.getSkillTree(item.skillTree);
    if (res && res.skillTree) {
      selectedSkillTree.value = {
        skillTree: res.skillTree,
        skills: Array.isArray(res.skills) ? res.skills : [],
      };
    }
  } catch (e) {
    skillTreeError.value = friendlyError(e);
  } finally {
    skillTreeLoading.value = false;
  }
}

async function openDetail(entry, { pushHistory = false } = {}) {
  if (!pushHistory) {
    captureScrollPosition();
    detailStack.value = [];
  } else if (selectedItem.value) {
    detailStack.value = [...detailStack.value, selectedItem.value];
  }
  selectedItem.value = { ...entry, prose: entry.prose || '' };
  selectedSkillTree.value = null;
  skillTreeError.value = '';
  detailLoading.value = true;
  detailError.value = '';
  await nextTick();
  scrollToTop();
  try {
    if (entry.type === 'buff') {
      const result = await api.resources.getBuff(entry.id);
      if (result && result.buff) selectedItem.value = result.buff;
    } else {
      const result = await api.resources.get(entry.id);
      if (result && result.resource) selectedItem.value = result.resource;
      await loadSkillTreeForItem(selectedItem.value);
    }
  } catch (e) {
    detailError.value = friendlyError(e);
  } finally {
    detailLoading.value = false;
  }
}

async function backOneStep() {
  if (detailStack.value.length > 0) {
    const prev = detailStack.value[detailStack.value.length - 1];
    detailStack.value = detailStack.value.slice(0, -1);
    selectedItem.value = prev;
    detailError.value = '';
    await loadSkillTreeForItem(prev);
    await nextTick();
    scrollToTop();
    return;
  }
  await backToDirectory();
}

async function backToDirectory() {
  selectedItem.value = null;
  detailStack.value = [];
  selectedSkillTree.value = null;
  skillTreeError.value = '';
  detailError.value = '';
  detailLoading.value = false;
  await nextTick();
  restoreScrollPosition();
}

function selectCategory(category) {
  activeCategory.value = category;
}

function triggerText(feature) {
  if (!feature || !feature.trigger) return '';
  return `trigger.condition: ${feature.trigger.condition || '（未填写）'}`;
}

function detailSummary(item) {
  if (!item) return '';
  return item.summary || item.note || '';
}

onMounted(loadResources);
</script>

<template>
  <header class="masthead">
    <h1>资源列表</h1>
    <p class="subtitle">按资源大类浏览已登记的资源与状态定义，点击条目在页内查看排版后的详细说明与效果结构。</p>
  </header>

  <!-- 视图一：资源目录（大类按钮 + 标题列表） -->
  <div v-if="!selectedItem" class="adv-resources-directory">
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>资源分类 <small>{{ filteredEntries.length }} / {{ allEntries.length }}</small></h2>
          <p class="adv-hint">
            数据来自 <code>GET /api/resources</code> 与 <code>GET /api/resources/buffs</code>。
            <template v-if="version">版本 <code>{{ version }}</code></template>
          </p>
        </div>
        <button type="button" class="adv-btn ghost small" :disabled="loading" @click="loadResources">
          {{ loading ? '加载中…' : '刷新资源' }}
        </button>
      </div>

      <div class="adv-cat-bar" role="tablist" aria-label="资源大类">
        <button
          v-for="cat in RESOURCE_CATEGORY_BUTTONS"
          :key="cat.value"
          type="button"
          role="tab"
          class="adv-cat-btn"
          :class="{ active: activeCategory === cat.value }"
          :aria-selected="activeCategory === cat.value"
          @click="selectCategory(cat.value)"
        >
          <span>{{ cat.label }}</span>
          <span class="adv-cat-count">{{ categoryCounts[cat.value] ?? 0 }}</span>
        </button>
      </div>

      <div class="adv-form-grid two">
        <label class="adv-field">
          <span>搜索（标题 / id / 价格 / 标签 / 特性）</span>
          <input v-model="search" class="adv-input" type="search" placeholder="例如：魔术师 / D+1000 / 火球 / 治疗" />
        </label>
        <div class="adv-field adv-field-end">
          <span>当前分类</span>
          <div class="adv-hint">
            <b>{{ RESOURCE_CATEGORY_BUTTONS.find((c) => c.value === activeCategory)?.label || activeCategory }}</b>
            · 显示 {{ filteredEntries.length }} 项（点击条目查看详情）
          </div>
        </div>
      </div>

      <p v-if="error" class="adv-alert adv-alert-error">{{ error }}</p>
      <div v-if="loading" class="adv-state-box">正在加载后端资源列表…</div>
      <div v-else-if="!error && !allEntries.length" class="adv-state-box adv-empty">
        <strong>后端暂未返回资源</strong>
        <span>请确认后端资源目录中存在合法的 .md 资源文件（README.md 会被跳过）。</span>
      </div>
      <div v-else-if="!loading && !filteredEntries.length" class="adv-state-box adv-empty">
        <strong>当前分类下没有匹配的资源</strong>
        <span>尝试切换上方大类按钮或清空搜索关键词。</span>
      </div>
    </section>

    <div v-if="!loading && filteredEntries.length" class="adv-resource-title-list">
      <button
        v-for="entry in filteredEntries"
        :key="`${entry.type}:${entry.id}`"
        type="button"
        class="adv-panel adv-resource-title-card"
        @click="openDetail(entry)"
      >
        <div class="adv-resource-title-main">
          <div class="adv-resource-title-line">
            <strong class="adv-resource-name">{{ entry.name }}</strong>
            <span class="adv-badge adv-badge-accent">{{ RESOURCE_TYPE_LABELS[entry.type] || entry.type }}</span>
            <span v-if="entry.essence" class="adv-badge">{{ entry.essence }}</span>
            <span v-if="formatResourceRank(entry)" class="adv-badge adv-badge-warn">{{ formatResourceRank(entry) }}</span>
            <span v-if="formatResourcePrice(entry)" class="adv-badge adv-badge-ok">{{ formatResourcePrice(entry) }}</span>
            <span v-if="entry.type === 'item' && entry.itemKind" class="adv-badge">
              {{ ITEM_KIND_LABELS[entry.itemKind] || entry.itemKind }}
            </span>
            <span v-if="entry.type === 'buff' && entry.persistence" class="adv-badge">
              {{ BUFF_PERSISTENCE_LABELS[entry.persistence] || entry.persistence }}
            </span>
            <span v-if="entry.skillTree && entry.type === 'skill'" class="adv-badge adv-badge-accent">
              专属：{{ skillTreeLabel(entry.skillTree) }}
            </span>
            <span v-else-if="entry.skillTree" class="adv-badge adv-badge-accent">
              含技能树：{{ skillTreeLabel(entry.skillTree) }}
            </span>
          </div>
          <p v-if="detailSummary(entry)" class="adv-resource-summary">{{ detailSummary(entry) }}</p>
          <div class="adv-resource-submeta">
            <code>{{ entry.id }}</code>
            <span v-if="entry.prerequisite">前提：{{ entry.prerequisite }}</span>
            <span v-if="entry.type !== 'buff'">等级上限 Lv.{{ entry.levelMax }}</span>
            <template v-if="Array.isArray(entry.tags) && entry.tags.length">
              <span v-for="tag in entry.tags" :key="tag" class="adv-tag-pill">#{{ tag }}</span>
            </template>
          </div>
        </div>
        <span class="adv-resource-enter">查看详情 →</span>
      </button>
    </div>
  </div>

  <!-- 视图二：页内资源详情（不跳转新页面，返回保留目录位置） -->
  <div v-else class="adv-resources-detail-view">
    <section class="adv-panel adv-detail-header-panel">
      <div class="adv-panel-head">
        <div class="adv-detail-title-group">
          <button type="button" class="adv-btn ghost small" @click="backOneStep">
            {{ detailStack.length ? `← 返回 ${detailStack[detailStack.length - 1].name}` : '← 返回目录' }}
          </button>
          <div>
            <div class="adv-resource-title">
              <h2>{{ selectedItem.name }}</h2>
              <span class="adv-badge adv-badge-accent">
                {{ RESOURCE_TYPE_LABELS[selectedItem.type] || selectedItem.type }} · {{ selectedItem.type }}
              </span>
              <span v-if="selectedItem.essence" class="adv-badge">{{ selectedItem.essence }}</span>
              <span v-if="formatResourceRank(selectedItem)" class="adv-badge adv-badge-warn">
                {{ formatResourceRank(selectedItem) }}
              </span>
              <span v-if="formatResourcePrice(selectedItem)" class="adv-badge adv-badge-ok">
                {{ formatResourcePrice(selectedItem) }}
              </span>
            </div>
            <p v-if="detailSummary(selectedItem)" class="adv-detail-summary">{{ detailSummary(selectedItem) }}</p>
          </div>
        </div>
        <button type="button" class="adv-btn ghost small" @click="backToDirectory">返回列表</button>
      </div>

      <div class="adv-meta-strip">
        <div class="adv-meta-cell">
          <span class="adv-meta-label">资源 ID</span>
          <code>{{ selectedItem.id }}</code>
        </div>
        <div v-if="formatResourceRank(selectedItem)" class="adv-meta-cell">
          <span class="adv-meta-label">评级</span>
          <b>{{ formatResourceRank(selectedItem) }}</b>
        </div>
        <div v-if="formatResourcePrice(selectedItem)" class="adv-meta-cell">
          <span class="adv-meta-label">价格</span>
          <b>{{ formatResourcePrice(selectedItem) }}</b>
        </div>
        <div v-if="selectedItem.essence" class="adv-meta-cell">
          <span class="adv-meta-label">本质</span>
          <b>{{ selectedItem.essence }}</b>
        </div>
        <div v-if="selectedItem.prerequisite" class="adv-meta-cell">
          <span class="adv-meta-label">前提</span>
          <b>{{ selectedItem.prerequisite }}</b>
        </div>
        <div v-if="selectedItem.type === 'item' && selectedItem.itemKind" class="adv-meta-cell">
          <span class="adv-meta-label">物品分类</span>
          <b>{{ ITEM_KIND_LABELS[selectedItem.itemKind] || selectedItem.itemKind }}（{{ selectedItem.itemKind }}）</b>
        </div>
        <div v-if="selectedItem.type === 'buff'" class="adv-meta-cell">
          <span class="adv-meta-label">持久化</span>
          <b>{{ BUFF_PERSISTENCE_LABELS[selectedItem.persistence] || selectedItem.persistence }}</b>
        </div>
        <div v-if="selectedItem.type === 'buff'" class="adv-meta-cell">
          <span class="adv-meta-label">层数上限</span>
          <b>{{ selectedItem.maxStacks ?? '不封顶' }}</b>
        </div>
        <div v-if="selectedItem.type !== 'buff'" class="adv-meta-cell">
          <span class="adv-meta-label">等级上限</span>
          <b>Lv.{{ selectedItem.levelMax }}（已录入 {{ (selectedItem.levels || []).length }} 级）</b>
        </div>
        <div v-if="selectedItem.skillTree" class="adv-meta-cell">
          <span class="adv-meta-label">{{ selectedItem.type === 'skill' ? '所属技能树（专属）' : '关联技能树' }}</span>
          <b>{{ skillTreeLabel(selectedItem.skillTree) }}</b>
        </div>
      </div>

      <div v-if="Array.isArray(selectedItem.tags) && selectedItem.tags.length" class="adv-tag-row">
        <span v-for="tag in selectedItem.tags" :key="tag" class="adv-tag-pill">#{{ tag }}</span>
      </div>
    </section>

    <!-- Markdown 正文解析渲染区 -->
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h3>详细说明</h3>
          <p class="adv-hint">解析自资源 Markdown 正文。</p>
        </div>
      </div>
      <div v-if="detailLoading" class="adv-state-box">正在加载资源详细说明…</div>
      <p v-else-if="detailError" class="adv-alert adv-alert-error">{{ detailError }}</p>
      <div v-else-if="renderedProseHtml" class="adv-md-body" v-html="renderedProseHtml"></div>
      <div v-else class="adv-state-box adv-empty">
        <strong>该资源暂无正文说明</strong>
      </div>
    </section>

    <!-- 机制结构区：等级 / 特性 / Ops -->
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h3>{{ selectedItem.type === 'buff' ? 'Buff 特性与 Effect-op 结构' : '等级、特性与 Effect-op 结构' }}</h3>
          <p class="adv-hint">以下为 YAML front-matter 中已接入后端引擎的自动化规则条目。</p>
        </div>
      </div>

      <template v-if="selectedItem.type === 'buff'">
        <div v-if="!(selectedItem.features || []).length" class="adv-hint">该 Buff 暂未配置 features / ops（留空待后续编写）。</div>
        <div v-for="feature in selectedItem.features" :key="feature.id" class="adv-resource-feature">
          <div class="adv-resource-feature-head">
            <b>{{ feature.name }}</b>
            <code>{{ feature.id }}</code>
            <span v-if="feature.trigger" class="adv-badge">触发：{{ triggerText(feature) }}</span>
          </div>
          <div v-if="!(feature.ops || []).length" class="adv-hint">该特性暂未配置 ops。</div>
          <div v-else class="adv-op-list">
            <div v-for="(op, index) in feature.ops" :key="index" class="adv-op-row">
              <code>{{ op.op }}</code>
              <span>{{ describeOp(op) }}</span>
              <span v-if="op.onTrigger" class="adv-badge adv-badge-warn">onTrigger</span>
            </div>
          </div>
        </div>
      </template>

      <template v-else>
        <div v-if="!(selectedItem.levels || []).length" class="adv-hint">没有等级内容。</div>
        <div v-for="level in selectedItem.levels" :key="level.level" class="adv-resource-level">
          <div class="adv-resource-level-head">
            <span class="adv-resource-level-tag">Lv.{{ level.level }}</span>
            <b>{{ level.name || `等级 ${level.level}` }}</b>
            <span v-if="level.rank" class="adv-badge adv-badge-warn">{{ level.rank }}</span>
            <span v-if="level.price" class="adv-badge adv-badge-ok">{{ level.price }}</span>
            <span v-if="level.prerequisite" class="adv-hint">前提：{{ level.prerequisite }}</span>
          </div>
          <p v-if="level.summary" class="adv-hint">{{ level.summary }}</p>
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
      </template>

      <div class="adv-actions" style="margin-top: 12px;">
        <button type="button" class="adv-btn ghost" @click="backOneStep">
          {{ detailStack.length ? `← 返回 ${detailStack[detailStack.length - 1].name}` : '← 返回目录' }}
        </button>
      </div>
    </section>

    <!-- 关联技能树聚合面板（当血统/改造/修炼/流派声明了 skillTree 时自动展示） -->
    <section v-if="selectedItem.skillTree && selectedItem.type !== 'skill' && selectedItem.type !== 'buff'" class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h3>{{ selectedSkillTree?.skillTree?.name || `技能树：${selectedItem.skillTree}` }}</h3>
          <p class="adv-hint">
            {{ selectedSkillTree?.skillTree?.summary || '该资源解锁的专属技能树，点击任意技能查看详细说明。' }}
          </p>
        </div>
        <span class="adv-badge adv-badge-accent">skillTree · {{ selectedItem.skillTree }}</span>
      </div>

      <div v-if="skillTreeLoading" class="adv-state-box">正在加载技能树节点…</div>
      <p v-else-if="skillTreeError" class="adv-alert adv-alert-error">{{ skillTreeError }}</p>
      <div v-else-if="!selectedSkillTree || !selectedSkillTree.skills.length" class="adv-state-box adv-empty">
        <strong>该技能树暂未登记专属技能</strong>
      </div>
      <div v-else class="adv-resource-title-list">
        <button
          v-for="skill in selectedSkillTree.skills"
          :key="skill.id"
          type="button"
          class="adv-panel adv-resource-title-card"
          @click="openDetail(skill, { pushHistory: true })"
        >
          <div class="adv-resource-title-main">
            <div class="adv-resource-title-line">
              <strong class="adv-resource-name">{{ skill.name }}</strong>
              <span v-if="skill.treeNode?.rank || formatResourceRank(skill)" class="adv-badge adv-badge-warn">
                {{ skill.treeNode?.rank || formatResourceRank(skill) }}
              </span>
              <span v-if="skill.treeNode?.free" class="adv-badge adv-badge-ok">开启赠送</span>
              <span v-else-if="formatResourcePrice(skill)" class="adv-badge adv-badge-ok">
                {{ formatResourcePrice(skill) }}
              </span>
              <span v-if="skill.treeNode?.requiredLevel && skill.treeNode.requiredLevel > 1" class="adv-badge">
                需 Lv.{{ skill.treeNode.requiredLevel }}
              </span>
            </div>
            <p v-if="detailSummary(skill) || skill.treeNode?.note" class="adv-resource-summary">
              {{ detailSummary(skill) || skill.treeNode?.note }}
            </p>
            <div class="adv-resource-submeta">
              <code>{{ skill.id }}</code>
              <span v-if="skill.treeNode?.note && detailSummary(skill)">{{ skill.treeNode.note }}</span>
            </div>
          </div>
          <span class="adv-resource-enter">查看技能 →</span>
        </button>
      </div>
    </section>
  </div>
</template>
