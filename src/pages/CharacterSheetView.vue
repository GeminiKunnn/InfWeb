<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { SHEETS, renderSheetBody, togglePerkBox } from '../js/character.js';
import {
  newSpell, newAttack, newEnergyPool, newPerk, newEquipment,
  newTrait, newPurchase, newRecord, newReduction, newOwnedResource, api as localStoreApi,
} from '../js/store.js';
import { api as backendApi, getAuthToken } from '../js/backend-api.js';
import { character, appState, sheetState } from '../js/state.js';
import { useApp } from '../composables/useApp';
import { flash } from '../js/ui.js';
import { friendlyError, RESOURCE_TYPE_LABELS } from '../js/room-utils.js';

const body = ref(null);
const { go, setActiveChar, setPurchaseCharacter } = useApp();

const SESSION_SHEET_TAB_KEY = 'infweb.character.tab';

function readSavedSheetTab() {
  try {
    if (typeof sessionStorage === 'undefined') return '';
    const saved = sessionStorage.getItem(SESSION_SHEET_TAB_KEY);
    if (saved && SHEETS.some((s) => s.id === saved)) return saved;
  } catch (e) {
    /* 忽略 */
  }
  return '';
}

function saveSheetTab(id) {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(SESSION_SHEET_TAB_KEY, id);
    }
  } catch (e) {
    /* 忽略 */
  }
}

function clearSavedSheetTab() {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(SESSION_SHEET_TAB_KEY);
    }
  } catch (e) {
    /* 忽略 */
  }
}

const activeTab = ref(readSavedSheetTab() || sheetState.active || 'main');

// 云端角色卡状态
const cloudCharId = ref('');
const cloudRevision = ref(0);
const cloudLoading = ref(false);
const cloudSaving = ref(false);
const cloudError = ref('');
const cloudNotice = ref('');
const resourceMap = ref(new Map());
const cloudVersionTick = ref(0); // 用于触发已购资源/装备面板刷新

const isCloudMode = computed(() => Boolean(cloudCharId.value && getAuthToken()));

const cloudProgress = computed(() => {
  void cloudVersionTick.value;
  const p = character.progress || {};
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

const ownedList = computed(() => {
  void cloudVersionTick.value;
  return (Array.isArray(character.ownedResources) ? character.ownedResources : []).map((row) => {
    const def = resourceMap.value.get(row.resourceId) || null;
    const isEquipItem = Boolean(def && def.type === 'item' && def.itemKind === 'equipment');
    const equipped = isEquipItem && (Array.isArray(character.equipment) ? character.equipment : []).some(
      (eq) => (row.instanceId && eq.instanceId === row.instanceId) || eq.resourceId === row.resourceId,
    );
    return {
      ...row,
      def,
      name: def?.name || row.resourceId,
      type: def?.type || '',
      typeLabel: def ? (RESOURCE_TYPE_LABELS[def.type] || def.type) : '资源',
      isEquipItem,
      equipped,
    };
  });
});

const inventoryList = computed(() => {
  void cloudVersionTick.value;
  return (Array.isArray(character.inventory) ? character.inventory : []).map((row) => {
    const def = resourceMap.value.get(row.id) || null;
    return {
      ...row,
      name: def?.name || row.id,
    };
  });
});

function reloadBody() {
  sheetState.active = activeTab.value;
  cloudVersionTick.value += 1;
  if (body.value) {
    body.value.innerHTML = '';
    renderSheetBody(body.value);
  }
}

function applyCloudDataToCharacter(data) {
  if (!data || typeof data !== 'object') return;
  const clone = JSON.parse(JSON.stringify(data));
  // 保持共享 character 对象引用不变，逐字段同步
  for (const key of Object.keys(clone)) {
    character[key] = clone[key];
  }
  if (!Array.isArray(character.ownedResources)) character.ownedResources = [];
  if (!Array.isArray(character.equipment)) character.equipment = [];
  if (!Array.isArray(character.inventory)) character.inventory = [];
  if (!character.progress || typeof character.progress !== 'object') {
    character.progress = { dStory: 0, cStory: 0, bStory: 0, aStory: 0, sStory: 0, score: 0, xp: 0 };
  }
}

function fallbackResolveFeaturesFromResourceMap() {
  const ownedList = Array.isArray(character.ownedResources) ? character.ownedResources : [];
  const equipmentList = Array.isArray(character.equipment) ? character.equipment : [];
  const map = resourceMap.value;
  if (!ownedList.length || !(map instanceof Map) || map.size === 0) return [];

  const out = [];
  for (const owned of ownedList) {
    const def = map.get(owned?.resourceId);
    if (!def) continue;
    const isConsumable = def.type === 'item' && def.itemKind === 'consumable';
    if (isConsumable || def.type === 'skill') continue;
    const isEquipment = def.type === 'item' && def.itemKind === 'equipment';
    if (isEquipment) {
      const equipped = equipmentList.some(
        (eq) => (owned.instanceId && eq.instanceId === owned.instanceId) || eq.resourceId === owned.resourceId,
      );
      if (!equipped) continue;
    }
    const maxLvl = Number.isInteger(owned.level) && owned.level > 0 ? owned.level : 1;
    for (const lvlDef of def.levels || []) {
      if (lvlDef.level > maxLvl) continue;
      for (const feat of lvlDef.features || []) {
        out.push({
          resourceId: owned.resourceId,
          resourceName: def.name || owned.resourceId,
          resourceType: def.type,
          level: lvlDef.level,
          levelName: lvlDef.name || '',
          featureId: feat.id,
          name: feat.name || feat.id,
          description: typeof feat.description === 'string' ? feat.description.trim() : '',
          trigger: feat.trigger ? { condition: feat.trigger.condition } : null,
          opsSummary: [],
          isEquipment,
        });
      }
    }
  }
  return out;
}

function syncDerivedFromResponse(res) {
  if (res && Array.isArray(res.features)) {
    sheetState.derivedFeatures = res.features;
  } else {
    sheetState.derivedFeatures = fallbackResolveFeaturesFromResourceMap();
  }
  const computed = res && res.computed && typeof res.computed === 'object' ? res.computed : null;
  sheetState.computedAttacks = Array.isArray(computed?.attacks) ? computed.attacks : [];
  sheetState.computedSpells = Array.isArray(computed?.spells) ? computed.spells : [];
  sheetState.computedEnergyPools = Array.isArray(computed?.energyPools) ? computed.energyPools : [];
}

async function loadCloudCharacter() {
  const id = appState.activeChar;
  if (!id || !getAuthToken()) {
    cloudCharId.value = '';
    cloudRevision.value = 0;
    syncDerivedFromResponse(null);
    reloadBody();
    return;
  }
  cloudCharId.value = String(id);
  cloudLoading.value = true;
  cloudError.value = '';
  try {
    const [charRes, resList] = await Promise.all([
      backendApi.characters.get(id),
      backendApi.resources.list().catch(() => null),
    ]);
    if (resList && Array.isArray(resList.resources)) {
      const map = new Map();
      for (const r of resList.resources) map.set(r.id, r);
      resourceMap.value = map;
    }
    if (charRes && charRes.data) {
      cloudRevision.value = charRes.revision || 1;
      applyCloudDataToCharacter(charRes.data);
      syncDerivedFromResponse(charRes);
    }
  } catch (e) {
    cloudError.value = `加载云端角色卡失败：${friendlyError(e)}`;
  } finally {
    cloudLoading.value = false;
    reloadBody();
  }
}

async function saveToCloud(successText = '✔ 已保存到云端角色卡') {
  if (!isCloudMode.value) return;
  cloudSaving.value = true;
  cloudError.value = '';
  cloudNotice.value = '';
  try {
    const res = await backendApi.characters.put(cloudCharId.value, {
      revision: cloudRevision.value,
      data: JSON.parse(JSON.stringify(character)),
    });
    if (res && res.data) {
      cloudRevision.value = res.revision;
      applyCloudDataToCharacter(res.data);
      syncDerivedFromResponse(res);
      reloadBody();
      cloudNotice.value = `${successText}（rev ${res.revision}）`;
      flash(successText);
    }
  } catch (e) {
    if (e && e.status === 409) {
      cloudError.value = `${friendlyError(e)}（请刷新后重试）`;
    } else {
      cloudError.value = friendlyError(e);
    }
  } finally {
    cloudSaving.value = false;
  }
}

async function toggleEquipItem(entry) {
  if (!entry || !entry.isEquipItem) return;
  if (!Array.isArray(character.equipment)) character.equipment = [];
  if (entry.equipped) {
    character.equipment = character.equipment.filter(
      (eq) => !((entry.instanceId && eq.instanceId === entry.instanceId) || eq.resourceId === entry.resourceId),
    );
  } else {
    character.equipment.push({
      ...newEquipment(),
      slot: '装备',
      name: entry.name,
      effect: entry.def?.summary || '',
      resourceId: entry.resourceId,
      instanceId: entry.instanceId || '',
    });
  }
  reloadBody();
  if (isCloudMode.value) {
    await saveToCloud(entry.equipped ? `已卸下「${entry.name}」并同步云端` : `已装备「${entry.name}」并同步云端`);
  }
}

function selectTab(id) {
  activeTab.value = id;
  saveSheetTab(id);
  reloadBody();
}

function back() {
  appState.activeChar = null;
  sheetState.derivedFeatures = [];
  sheetState.computedAttacks = [];
  sheetState.computedSpells = [];
  sheetState.computedEnergyPools = [];
  if (sheetState.collapsedDerivedKeys instanceof Set) sheetState.collapsedDerivedKeys.clear();
  setActiveChar(null);
  clearSavedSheetTab();
  go('characters');
}

async function confirmDeleteCharacter() {
  if (isCloudMode.value) {
    const ok = typeof window === 'undefined' || window.confirm(`确定要永久删除云端角色卡「${character.concepts?.name || cloudCharId.value}」吗？`);
    if (!ok) return;
    cloudSaving.value = true;
    cloudError.value = '';
    try {
      await backendApi.characters.remove(cloudCharId.value);
      flash('✔ 云端角色卡已删除');
      appState.activeChar = null;
      setActiveChar(null);
      clearSavedSheetTab();
      go('characters');
    } catch (e) {
      cloudError.value = friendlyError(e);
    } finally {
      cloudSaving.value = false;
    }
    return;
  }
  flash('本地示例角色卡不支持删除，请登录后管理云端角色卡');
}

function openResourceShop() {
  if (appState.activeChar) setPurchaseCharacter(appState.activeChar);
  go('resources');
}

function saveCharacter() {
  const ok = localStoreApi.save(character);
  flash(ok ? '✔ 角色卡已导出' : '✘ 导出失败');
}

function onDocClick(e) {
  const t = e.target;
  if (!t || !t.closest) return;
  const btn = t.closest('[data-action]');
  if (!btn) return;
  const act = btn.dataset.action;
  if (act === 'save') saveCharacter();
  else if (act === 'delete-character') confirmDeleteCharacter();
  else if (act === 'set-sheet') return;
  else if (act === 'add-spell') { character.spells.push(newSpell()); reloadBody(); }
  else if (act === 'add-attack') { character.specialAttacks.push(newAttack()); reloadBody(); }
  else if (act === 'add-energy') { character.energyPools.push(newEnergyPool()); reloadBody(); }
  else if (act === 'add-perk') { character.perks.push(newPerk()); reloadBody(); }
  else if (act === 'add-equip') { character.equipment.push(newEquipment()); reloadBody(); }
  else if (act === 'add-trait') { character.traits.push(newTrait()); reloadBody(); }
  else if (act === 'add-purchase') { character.resources.purchases.push(newPurchase()); reloadBody(); }
  else if (act === 'add-record') { character.resources.records.push(newRecord()); reloadBody(); }
  else if (act === 'add-reduction') { character.defense.reduction.push(newReduction()); reloadBody(); }
  else if (act === 'add-owned') { character.ownedResources.push(newOwnedResource()); reloadBody(); }
  else if (act === 'remove-reduction') { character.defense.reduction.splice(Number(btn.dataset.index), 1); reloadBody(); }
  else if (act === 'toggle-perk-box') togglePerkBox(btn);
  else if (act === 'del-row') deleteRow(btn.dataset.kind, Number(btn.dataset.index), btn.dataset.rowid);
}

function deleteRow(kind, index, rowId) {
  const byId = (arr) => (typeof rowId === 'string' && rowId ? arr.findIndex((x) => x.id === rowId) : index);
  if (kind === 'spell') character.spells.splice(byId(character.spells), 1);
  else if (kind === 'attack') character.specialAttacks.splice(byId(character.specialAttacks), 1);
  else if (kind === 'energy') character.energyPools.splice(byId(character.energyPools), 1);
  else if (kind === 'perk') character.perks.splice(index, 1);
  else if (kind === 'equip') character.equipment.splice(index, 1);
  else if (kind === 'trait') character.traits.splice(index, 1);
  else if (kind === 'purchase') character.resources.purchases.splice(index, 1);
  else if (kind === 'record') character.resources.records.splice(index, 1);
  else if (kind === 'owned') character.ownedResources.splice(index, 1);
  reloadBody();
}

onMounted(() => {
  loadCloudCharacter();
  document.addEventListener('click', onDocClick);
});
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick);
});
</script>

<template>
  <div class="char-head">
    <header class="masthead">
      <h1>鲲版无限角色卡</h1>
      <p class="subtitle">
        <template v-if="isCloudMode">云端角色卡 · rev {{ cloudRevision }}（修改后请点「保存到云端」）</template>
        <template v-else>本地角色卡预览模式</template>
      </p>
    </header>
    <button type="button" class="char-back" @click="back">← 返回角色管理</button>
  </div>

  <!-- 云端资产、余额与装备穿脱快捷面板 -->
  <section v-if="isCloudMode" class="adv-panel" style="margin-bottom: 14px;">
    <div class="adv-panel-head">
      <div>
        <h3>云端资产与装备穿脱</h3>
        <p class="adv-hint">
          支线与分数余额：
          <b>S×{{ cloudProgress.S }} · A×{{ cloudProgress.A }} · B×{{ cloudProgress.B }} · C×{{ cloudProgress.C }} · D×{{ cloudProgress.D }}</b>
          · 分数 <b>{{ cloudProgress.score }}</b> · XP <b>{{ cloudProgress.xp }}</b>
        </p>
      </div>
      <div class="adv-actions">
        <button type="button" class="adv-btn ghost small" :disabled="cloudLoading" @click="loadCloudCharacter">
          {{ cloudLoading ? '刷新中…' : '刷新云端数据' }}
        </button>
        <button type="button" class="adv-btn primary small" :disabled="cloudSaving" @click="saveToCloud()">
          {{ cloudSaving ? '保存中…' : '保存到云端' }}
        </button>
      </div>
    </div>

    <p v-if="cloudError" class="adv-alert adv-alert-error">{{ cloudError }}</p>
    <p v-if="cloudNotice" class="adv-alert adv-alert-info">{{ cloudNotice }}</p>

    <div v-if="ownedList.length" class="adv-tag-row" style="margin-top: 8px; gap: 8px; flex-wrap: wrap;">
      <div
        v-for="item in ownedList"
        :key="item.instanceId || item.resourceId"
        style="display:inline-flex;align-items:center;gap:6px;padding:4px 8px;border:1px solid var(--line);border-radius:8px;"
      >
        <span class="adv-badge adv-badge-accent">{{ item.typeLabel }}</span>
        <b>{{ item.name }}</b>
        <span v-if="item.level && (!item.def || item.def.levelMax > 1)" class="adv-hint">Lv.{{ item.level }}</span>
        <span v-if="item.qty > 1" class="adv-hint">×{{ item.qty }}</span>
        <button
          v-if="item.isEquipItem"
          type="button"
          class="adv-btn small"
          :class="item.equipped ? 'primary' : 'ghost'"
          :disabled="cloudSaving"
          @click="toggleEquipItem(item)"
        >
          {{ item.equipped ? '已装备（点击卸下）' : '未装备（点击装备）' }}
        </button>
      </div>
    </div>
    <p v-else class="adv-hint" style="margin-top: 6px;">暂未购入血统、技能或装备，可点击下方「+ 去资源列表兑换」。</p>

    <div v-if="inventoryList.length" class="adv-tag-row" style="margin-top: 8px;">
      <span class="adv-hint">背包消耗品：</span>
      <span v-for="inv in inventoryList" :key="inv.id" class="adv-badge">
        {{ inv.name }} ×{{ inv.qty }}
      </span>
    </div>
  </section>

  <!-- 标签栏（Vue 原生渲染） -->
  <nav class="sheet-tabs">
    <button
      v-for="s in SHEETS"
      :key="s.id"
      type="button"
      class="sheet-tab"
      :class="{ active: activeTab === s.id }"
      @click="selectTab(s.id)"
    >
      {{ s.label }}
    </button>
  </nav>

  <!-- 面板主体：复用原 renderSheetBody 渲染（UI/计算与旧一致） -->
  <div class="sheet-body" ref="body"></div>

  <div class="action-bar">
    <button v-if="isCloudMode" type="button" class="btn action-button" :disabled="cloudSaving" @click="saveToCloud()">
      {{ cloudSaving ? '保存中…' : '保存到云端' }}
    </button>
    <button type="button" class="btn action-button" @click="openResourceShop">+ 去资源列表兑换</button>
    <button type="button" class="btn action-button" @click="saveCharacter">导出角色卡</button>
    <button type="button" class="btn action-button btn-danger" :disabled="cloudSaving" @click="confirmDeleteCharacter">删除角色卡</button>
  </div>
</template>
