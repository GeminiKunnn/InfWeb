<script setup>
// 资源列表与页内详情视图：顶部大类按钮对应 resources/ 下全部目录（含 Buff），
// 目录仅展示标题与关键元信息，点击后在页内切换详情 div 渲染解析后的 Markdown 正文，
// 返回目录时恢复进入前的分类、搜索与滚动位置。
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { api, getAuthToken } from '../js/backend-api.js';
import { useApp } from '../composables/useApp.js';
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

// 角色卡购买/兑换状态（钱包栏 + 购买确认 + 高阶支线向下兑换询问弹窗）
const { state: appNavState, setPurchaseCharacter } = useApp();
const myCharacters = ref([]);
const charsLoading = ref(false);
const charsError = ref('');
const selectedCharId = ref('');
const selectedChar = ref(null); // { characterId, revision, data, ... }
const charDetailLoading = ref(false);
const purchaseQty = ref(1);
const purchasing = ref(false);
const purchaseError = ref('');
const purchaseNotice = ref('');
// 高阶支线向下兑换询问弹窗状态
const downgradePrompt = ref(null); // { resourceId, name, targetLevel, qty, details }

const isLoggedIn = computed(() => Boolean(getAuthToken()));

const charProgress = computed(() => {
  const p = selectedChar.value?.data?.progress || {};
  return {
    S: Math.max(0, Math.trunc(Number(p.sStory) || 0)),
    A: Math.max(0, Math.trunc(Number(p.aStory) || 0)),
    B: Math.max(0, Math.trunc(Number(p.bStory) || 0)),
    C: Math.max(0, Math.trunc(Number(p.cStory) || 0)),
    D: Math.max(0, Math.trunc(Number(p.dStory) || 0)),
    score: Math.max(0, Math.trunc(Number(p.score) || 0)),
    xp: Math.max(0, Math.trunc(Number(p.xp) || 0)),
  };
});

function ownedEntryFor(resourceId) {
  const list = selectedChar.value?.data?.ownedResources;
  if (!Array.isArray(list)) return null;
  return list.find((o) => o.resourceId === resourceId) || null;
}

function inventoryQtyFor(resourceId) {
  const list = selectedChar.value?.data?.inventory;
  if (!Array.isArray(list)) return 0;
  const found = list.find((i) => i.id === resourceId);
  return found ? (Number(found.qty) || 0) : 0;
}

function ownedSummaryFor(item) {
  if (!selectedChar.value || !item || item.type === 'buff') return '';
  if (item.type === 'item' && item.itemKind === 'consumable') {
    const qty = inventoryQtyFor(item.id);
    return qty > 0 ? `背包持有 ×${qty}` : '';
  }
  const owned = ownedEntryFor(item.id);
  if (!owned) return '';
  if (item.type === 'item') return `已拥有 ×${owned.qty || 1}`;
  if ((item.levelMax || 1) > 1) return `当前 Lv.${owned.level || 1} / ${item.levelMax}`;
  return '已拥有';
}

const currentPurchaseInfo = computed(() => {
  const item = selectedItem.value;
  if (!item || item.type === 'buff') return null;
  if (!selectedChar.value) {
    return { canBuy: false, disabledReason: isLoggedIn.value ? '请先在上方选择目标角色卡' : '请先登录后端账号并选择角色卡' };
  }
  if (item.type === 'item') {
    const price = item.levels?.[0]?.price || item.price || '0';
    return {
      canBuy: true,
      isItem: true,
      targetLevel: 1,
      price,
      buttonLabel: `购买 ×${Math.max(1, Math.trunc(Number(purchaseQty.value) || 1))}（单价 ${price}）`,
    };
  }
  const owned = ownedEntryFor(item.id);
  if ((item.levelMax || 1) > 1) {
    const currentLv = owned ? (owned.level || 1) : 0;
    if (currentLv >= item.levelMax) {
      return { canBuy: false, maxed: true, disabledReason: `已升至最高等级 Lv.${item.levelMax}` };
    }
    const nextLv = currentLv + 1;
    const lvlDef = (item.levels || []).find((l) => l.level === nextLv);
    const price = lvlDef?.price || item.price || '免费';
    return {
      canBuy: true,
      isUpgrade: currentLv > 0,
      targetLevel: nextLv,
      price,
      buttonLabel: currentLv > 0
        ? `升级至 Lv.${nextLv}${lvlDef?.name ? `（${lvlDef.name}）` : ''} · ${price}`
        : `兑换 Lv.1${lvlDef?.name ? `（${lvlDef.name}）` : ''} · ${price}`,
    };
  }
  if (owned) {
    return { canBuy: false, owned: true, disabledReason: '角色已拥有该资源' };
  }
  const price = item.levels?.[0]?.price || item.price || '免费';
  return {
    canBuy: true,
    targetLevel: 1,
    price,
    buttonLabel: /^(赠送|免费|无|0)?$/.test(String(price).trim())
      ? '免费领取 / 兑换'
      : `购买（${price}）`,
  };
});

async function loadMyCharacters() {
  if (!getAuthToken()) {
    myCharacters.value = [];
    selectedCharId.value = '';
    selectedChar.value = null;
    return;
  }
  charsLoading.value = true;
  charsError.value = '';
  try {
    const res = await api.characters.list();
    const list = Array.isArray(res?.characters) ? res.characters : [];
    myCharacters.value = list;
    const preferred = appNavState.purchaseCharacterId;
    if (preferred && list.some((c) => c.characterId === preferred)) {
      selectedCharId.value = preferred;
    } else if (!selectedCharId.value || !list.some((c) => c.characterId === selectedCharId.value)) {
      selectedCharId.value = list.length ? list[0].characterId : '';
    }
    if (selectedCharId.value) {
      await loadSelectedCharacter(selectedCharId.value);
    } else {
      selectedChar.value = null;
    }
  } catch (e) {
    charsError.value = friendlyError(e);
  } finally {
    charsLoading.value = false;
  }
}

async function loadSelectedCharacter(charId) {
  if (!charId) {
    selectedChar.value = null;
    return;
  }
  charDetailLoading.value = true;
  charsError.value = '';
  try {
    const res = await api.characters.get(charId);
    if (res && res.characterId) {
      selectedChar.value = res;
      setPurchaseCharacter(charId);
    }
  } catch (e) {
    charsError.value = friendlyError(e);
  } finally {
    charDetailLoading.value = false;
  }
}

watch(selectedCharId, (nextId, prevId) => {
  if (nextId && nextId !== prevId) {
    loadSelectedCharacter(nextId);
  }
});

async function submitPurchase(item, { targetLevel = 1, qty = 1, allowDowngrade = false } = {}) {
  if (!selectedChar.value || !item) return;
  purchasing.value = true;
  purchaseError.value = '';
  purchaseNotice.value = '';
  try {
    const res = await api.characters.purchase(selectedChar.value.characterId, {
      revision: selectedChar.value.revision,
      resourceId: item.id,
      targetLevel,
      qty: item.type === 'item' ? Math.max(1, Math.trunc(Number(qty) || 1)) : 1,
      allowDowngrade,
    });
    if (res && res.characterId) {
      selectedChar.value = res;
      downgradePrompt.value = null;
      const p = res.purchase;
      const convText = p?.downgraded && Array.isArray(p.conversions) && p.conversions.length
        ? `（已折算高阶支线：${p.conversions.map((c) => `${c.count}点${c.from}级→${c.gained}点${c.to}级`).join('，')}）`
        : '';
      purchaseNotice.value = `兑换成功：已为「${res.data?.concepts?.name || '角色'}」${p?.isUpgrade ? '升级' : '购入'}「${p?.name || item.name}」，消耗 ${p?.costText || '免费'}${convText}。若在房间中，请等主持人开启同步后再点同步。`;
    }
  } catch (e) {
    if (e && e.status === 409 && e.details?.reason === 'DOWNGRADE_CONFIRMATION_REQUIRED') {
      downgradePrompt.value = {
        item,
        targetLevel,
        qty: item.type === 'item' ? Math.max(1, Math.trunc(Number(qty) || 1)) : 1,
        details: e.details,
      };
    } else if (e && e.status === 409) {
      // 可能是 revision 冲突，自动刷新一次角色卡
      purchaseError.value = `${friendlyError(e)}（已自动刷新角色卡状态）`;
      await loadSelectedCharacter(selectedChar.value.characterId);
    } else {
      purchaseError.value = friendlyError(e);
    }
  } finally {
    purchasing.value = false;
  }
}

async function confirmDowngradeAndBuy() {
  if (!downgradePrompt.value) return;
  const { item, targetLevel, qty } = downgradePrompt.value;
  await submitPurchase(item, { targetLevel, qty, allowDowngrade: true });
}

function cancelDowngradePrompt() {
  downgradePrompt.value = null;
}

function formatWalletLine(w) {
  if (!w) return '';
  const tiers = ['S', 'A', 'B', 'C', 'D']
    .filter((t) => (w[t] || 0) > 0)
    .map((t) => `${t}×${w[t]}`);
  return tiers.length ? tiers.join(' · ') : '无剩余支线点';
}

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
  purchaseError.value = '';
  purchaseNotice.value = '';
  purchaseQty.value = 1;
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

onMounted(() => {
  loadResources();
  loadMyCharacters();
});
</script>

<template>
  <header class="masthead">
    <h1>资源列表</h1>
    <p class="subtitle">按资源大类浏览已登记的资源与状态定义，选择角色卡后可直接兑换购买（高阶支线可按 1高阶=2次阶 询问折算）。</p>
  </header>

  <!-- 顶部角色卡钱包栏：选择兑换目标角色与查看余额 -->
  <section class="adv-panel" style="margin-bottom: 14px;">
    <div class="adv-panel-head">
      <div>
        <h3>角色卡兑换钱包</h3>
        <p class="adv-hint">
          <template v-if="!isLoggedIn">
            当前未登录后端账号，仅可浏览资源目录；登录后可选择名下角色卡直接兑换购买。
          </template>
          <template v-else-if="myCharacters.length">
            兑换后直接更新角色卡库；房间内仍需主持人开启同步开关后手动点击同步。
          </template>
          <template v-else>
            当前账号暂无后端角色卡，可先在「角色管理」创建或导入。
          </template>
        </p>
      </div>
      <button v-if="isLoggedIn" type="button" class="adv-btn ghost small" :disabled="charsLoading || charDetailLoading" @click="loadMyCharacters">
        {{ charsLoading || charDetailLoading ? '刷新中…' : '刷新角色钱包' }}
      </button>
    </div>

    <p v-if="charsError" class="adv-alert adv-alert-error">{{ charsError }}</p>

    <div v-if="isLoggedIn && myCharacters.length" class="adv-form-grid two" style="align-items: end;">
      <label class="adv-field">
        <span>当前兑换目标角色</span>
        <select v-model="selectedCharId" class="adv-input">
          <option v-for="c in myCharacters" :key="c.characterId" :value="c.characterId">
            {{ c.name || '未命名角色' }}（{{ c.characterId.slice(0, 8) }}）
          </option>
        </select>
      </label>
      <div v-if="selectedChar" class="adv-field">
        <span>当前余额（支线点 / 分数）</span>
        <div class="adv-tag-row" style="margin-top: 4px;">
          <span class="adv-badge adv-badge-warn">S×{{ charProgress.S }}</span>
          <span class="adv-badge adv-badge-warn">A×{{ charProgress.A }}</span>
          <span class="adv-badge adv-badge-warn">B×{{ charProgress.B }}</span>
          <span class="adv-badge adv-badge-warn">C×{{ charProgress.C }}</span>
          <span class="adv-badge adv-badge-warn">D×{{ charProgress.D }}</span>
          <span class="adv-badge adv-badge-ok">分数 {{ charProgress.score }}</span>
        </div>
      </div>
    </div>
  </section>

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
            <span v-if="ownedSummaryFor(entry)" class="adv-badge adv-badge-ok">
              {{ ownedSummaryFor(entry) }}
            </span>
          </div>
          <p v-if="detailSummary(entry)" class="adv-resource-summary">{{ detailSummary(entry) }}</p>
          <div class="adv-resource-submeta">
            <code>{{ entry.id }}</code>
            <span v-if="entry.prerequisite">前提：{{ entry.prerequisite }}</span>
            <span v-if="entry.type !== 'buff' && entry.type !== 'skill'">等级上限 Lv.{{ entry.levelMax }}</span>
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
          <span class="adv-meta-label">{{ selectedItem.type === 'skill' ? '技能等级' : '评级' }}</span>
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
        <div v-if="selectedItem.type !== 'buff' && selectedItem.type !== 'skill'" class="adv-meta-cell">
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

      <!-- 页内兑换/购买操作区 -->
      <div v-if="currentPurchaseInfo" class="adv-panel" style="margin-top: 12px; padding: 12px; background: var(--surface-alt, rgba(255,255,255,0.03));">
        <p v-if="purchaseError" class="adv-alert adv-alert-error" style="margin-bottom: 8px;">{{ purchaseError }}</p>
        <p v-if="purchaseNotice" class="adv-alert adv-alert-info" style="margin-bottom: 8px;">{{ purchaseNotice }}</p>
        <div class="adv-actions" style="justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
          <div class="adv-hint">
            <template v-if="selectedChar">
              目标角色：<b>{{ selectedChar.data?.concepts?.name || '未命名角色' }}</b>
              <span v-if="ownedSummaryFor(selectedItem)" class="adv-badge adv-badge-ok" style="margin-left: 8px;">
                {{ ownedSummaryFor(selectedItem) }}
              </span>
            </template>
            <template v-else>{{ currentPurchaseInfo.disabledReason }}</template>
          </div>
          <div class="adv-actions" style="align-items: center; gap: 8px;">
            <label v-if="currentPurchaseInfo.isItem && currentPurchaseInfo.canBuy" style="display:flex;align-items:center;gap:6px;">
              <span class="adv-hint">数量</span>
              <input v-model.number="purchaseQty" class="adv-input" type="number" min="1" step="1" style="width:76px;" />
            </label>
            <button
              v-if="currentPurchaseInfo.canBuy"
              type="button"
              class="adv-btn primary"
              :disabled="purchasing"
              @click="submitPurchase(selectedItem, { targetLevel: currentPurchaseInfo.targetLevel, qty: purchaseQty })"
            >
              {{ purchasing ? '兑换中…' : currentPurchaseInfo.buttonLabel }}
            </button>
            <span v-else-if="selectedChar" class="adv-badge">
              {{ currentPurchaseInfo.disabledReason }}
            </span>
          </div>
        </div>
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
          <h3>{{ selectedItem.type === 'buff' ? 'Buff 特性与 Effect-op 结构' : (selectedItem.type === 'skill' ? '特性与 Effect-op 结构' : '等级、特性与 Effect-op 结构') }}</h3>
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
          <div v-if="selectedItem.type !== 'skill'" class="adv-resource-level-head">
            <span class="adv-resource-level-tag">Lv.{{ level.level }}</span>
            <b>{{ level.name || `等级 ${level.level}` }}</b>
            <span v-if="level.rank" class="adv-badge adv-badge-warn">{{ level.rank }}</span>
            <span v-if="level.price" class="adv-badge adv-badge-ok">{{ level.price }}</span>
            <span v-if="level.prerequisite" class="adv-hint">前提：{{ level.prerequisite }}</span>
          </div>
          <p v-if="selectedItem.type !== 'skill' && level.summary" class="adv-hint">{{ level.summary }}</p>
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
              <span v-if="ownedSummaryFor(skill)" class="adv-badge adv-badge-ok">
                {{ ownedSummaryFor(skill) }}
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

  <!-- 高阶支线向下兑换（1高阶=2次阶）二次确认弹窗 -->
  <div v-if="downgradePrompt" class="adv-modal-backdrop" @click.self="cancelDowngradePrompt">
    <div class="adv-modal-card">
      <div class="adv-panel-head">
        <h3>支线点不足，是否使用高阶支线向下兑换？</h3>
        <button type="button" class="adv-btn ghost small" @click="cancelDowngradePrompt">✕</button>
      </div>
      <p class="adv-hint" style="margin-bottom: 10px;">
        兑换 <b>{{ downgradePrompt.item.name }}</b> 所需同级支线点不足，可按 <b>1 高阶 = 2 次阶</b> 自动拆分为下级支线并找零：
      </p>
      <div class="adv-meta-strip" style="margin-bottom: 12px;">
        <div class="adv-meta-cell">
          <span class="adv-meta-label">兑换方案</span>
          <b>
            {{ (downgradePrompt.details?.conversions || []).map((c) => `${c.count}点 ${c.from}级 → ${c.gained}点 ${c.to}级`).join('；') }}
          </b>
        </div>
        <div class="adv-meta-cell">
          <span class="adv-meta-label">兑换前支线</span>
          <span>{{ formatWalletLine(downgradePrompt.details?.wallet) }}</span>
        </div>
        <div class="adv-meta-cell">
          <span class="adv-meta-label">扣费后剩余支线</span>
          <b>{{ formatWalletLine(downgradePrompt.details?.afterWallet) }}</b>
        </div>
        <div class="adv-meta-cell">
          <span class="adv-meta-label">扣费后剩余分数</span>
          <b>{{ downgradePrompt.details?.scoreAfter ?? charProgress.score }} 分</b>
        </div>
      </div>
      <div class="adv-actions" style="justify-content: flex-end; gap: 8px;">
        <button type="button" class="adv-btn ghost" :disabled="purchasing" @click="cancelDowngradePrompt">取消</button>
        <button type="button" class="adv-btn primary" :disabled="purchasing" @click="confirmDowngradeAndBuy">
          {{ purchasing ? '兑换中…' : '确认向下兑换并购买' }}
        </button>
      </div>
    </div>
  </div>
</template>
