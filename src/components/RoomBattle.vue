<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import RewardFields from './RewardFields.vue';
import { api } from '../js/backend-api.js';
import { backend, mutateRoom, roomState } from '../js/room-store.js';
import { ensureMapImage, mapImages } from '../js/map-images.js';
import {
  attackKey,
  chebyshevDistance,
  cloneReward,
  emptyReward,
  formatDateText,
  OUTCOME_LABELS,
  parseAttackKey,
  rewardSummaryText,
  TEAM_LABELS,
  toInteger,
} from '../js/room-utils.js';

const emit = defineEmits(['navigate']);

const current = computed(() => roomState.current);
const room = computed(() => current.value && current.value.room);
const isOwner = computed(() => !!(
  current.value && backend.user && room.value && room.value.ownerUserId === backend.user.id
));
const maps = computed(() => (
  isOwner.value && Array.isArray(current.value?.maps) ? current.value.maps : []
));
const monsterPresets = computed(() => (
  isOwner.value && Array.isArray(current.value?.monsters) ? current.value.monsters : []
));
const battleMaps = computed(() => maps.value.filter((map) => map.kind === 'battle'));
const active = computed(() => (current.value ? current.value.activeEncounter : null));
const activeMap = computed(() => (active.value ? active.value.map : null));
const allActors = computed(() => (
  Array.isArray(current.value?.actors) ? current.value.actors : []
));
const actorById = computed(() => Object.fromEntries(allActors.value.map((actor) => [actor.id, actor])));

const localError = ref('');
const historyError = ref('');
const encounterHistory = ref([]);

const startForm = reactive({ name: '', mapId: '', reward: emptyReward() });
const monsterAdd = reactive({ templateId: '', x: 0, y: 0, team: 'enemy', name: '' });
const endOutcome = ref('victory');
const attackForm = reactive({ attackerId: '', attackKey: '', targetActorId: '' });
const positionDraft = reactive({});
const pendingPlacementActorId = ref('');
const selectedCombatantId = ref('');
const encounterEdit = reactive({ name: '', reward: emptyReward() });

const activeCombatants = computed(() => (
  active.value && Array.isArray(active.value.combatants) ? active.value.combatants : []
));
const sortedCombatants = computed(() => {
  const list = [...activeCombatants.value];
  return list.sort((a, b) => {
    if (a.initiative == null && b.initiative == null) return 0;
    if (a.initiative == null) return 1;
    if (b.initiative == null) return -1;
    return b.initiative - a.initiative || b.initiativeBonus - a.initiativeBonus
      || a.actorId.localeCompare(b.actorId);
  });
});
const currentCombatant = computed(() => activeCombatants.value.find((c) => (
  active.value && c.id === active.value.currentCombatantId
)) || null);

const placedTokens = computed(() => {
  if (!activeMap.value) return [];
  const width = Math.max(1, activeMap.value.widthCells);
  const height = Math.max(1, activeMap.value.heightCells);
  const groups = new Map();
  for (const combatant of activeCombatants.value) {
    if (combatant.x == null || combatant.y == null) continue;
    const key = `${combatant.x},${combatant.y}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(combatant);
  }
  const offsets = [
    [0, 0], [0.24, 0.14], [-0.24, 0.14], [0.14, -0.24], [-0.14, -0.24],
  ];
  const tokens = [];
  for (const group of groups.values()) {
    group.forEach((combatant, index) => {
      const offset = offsets[index % offsets.length];
      tokens.push({
        ...combatant,
        stackIndex: index,
        stackCount: group.length,
        leftPct: ((combatant.x + 0.5 + offset[0]) / width) * 100,
        topPct: ((combatant.y + 0.5 + offset[1]) / height) * 100,
      });
    });
  }
  return tokens;
});

const selectedCombatant = computed(() => (
  activeCombatants.value.find((c) => c.actorId === selectedCombatantId.value) || null
));

const controllableCombatants = computed(() => (
  activeCombatants.value.filter((c) => canControlCombatant(c) && !c.dead)
));
const attackAttacker = computed(() => actorById.value[attackForm.attackerId] || null);
const attackerAttacks = computed(() => (attackAttacker.value ? attackAttacker.value.attacks || [] : []));
const attackTargets = computed(() => activeCombatants.value.filter((c) => (
  c.actorId !== attackForm.attackerId && !c.dead
)));
const attackerCombatant = computed(() => activeCombatants.value.find((c) => (
  c.actorId === attackForm.attackerId
)) || null);
const targetCombatant = computed(() => activeCombatants.value.find((c) => (
  c.actorId === attackForm.targetActorId
)) || null);
const attackDistance = computed(() => (
  attackerCombatant.value && targetCombatant.value
    ? chebyshevDistance(attackerCombatant.value, targetCombatant.value) : null
));

const canvasStyle = computed(() => {
  if (!activeMap.value) return {};
  const width = Math.max(1, activeMap.value.widthCells);
  const height = Math.max(1, activeMap.value.heightCells);
  const ratio = width / height;
  return {
    aspectRatio: `${width} / ${height}`,
    width: `min(100%, calc(68vh * ${ratio}))`,
    '--cols': width,
    '--rows': height,
  };
});

function canControlCombatant(combatant) {
  if (!combatant || !backend.user) return false;
  if (isOwner.value) return true;
  const actor = actorById.value[combatant.actorId];
  return !!(actor && actor.controllerUserId === backend.user.id);
}

function combatantDisplayName(combatant) {
  return combatant ? combatant.name || combatant.actorId : '—';
}

function combatantKindLabel(combatant) {
  if (!combatant || combatant.kind !== 'character') return '怪物';
  const actor = actorById.value[combatant.actorId];
  return actor && actor.isNpc ? 'NPC 角色' : '玩家角色';
}

function syncPositionDrafts() {
  const activeIds = new Set();
  for (const combatant of activeCombatants.value) {
    activeIds.add(combatant.actorId);
    positionDraft[combatant.actorId] = {
      x: combatant.x == null ? 0 : combatant.x,
      y: combatant.y == null ? 0 : combatant.y,
    };
  }
  for (const key of Object.keys(positionDraft)) {
    if (!activeIds.has(key)) delete positionDraft[key];
  }
}

function resetAttackSelection() {
  const attackers = controllableCombatants.value;
  if (!attackers.some((c) => c.actorId === attackForm.attackerId)) {
    const preferred = attackers.find((c) => c.x != null) || attackers[0];
    attackForm.attackerId = preferred ? preferred.actorId : '';
  }
  const attacks = attackerAttacks.value;
  if (!attacks.some((attack) => attackKey(attack) === attackForm.attackKey)) {
    attackForm.attackKey = attacks.length ? attackKey(attacks[0]) : '';
  }
  const targets = attackTargets.value;
  if (!targets.some((c) => c.actorId === attackForm.targetActorId)) {
    const preferred = targets.find((c) => c.x != null) || targets[0];
    attackForm.targetActorId = preferred ? preferred.actorId : '';
  }
}

watch(activeCombatants, () => {
  syncPositionDrafts();
  if (selectedCombatantId.value && !activeCombatants.value.some((c) => c.actorId === selectedCombatantId.value)) {
    selectedCombatantId.value = '';
  }
  resetAttackSelection();
}, { immediate: true, deep: true });

watch(
  () => [attackForm.attackerId, attackForm.targetActorId],
  () => { resetAttackSelection(); },
);

watch(() => activeMap.value && activeMap.value.id, (mapId) => {
  if (mapId) ensureMapImage(mapId);
}, { immediate: true });

watch(battleMaps, (list) => {
  if (!list.some((map) => map.id === startForm.mapId)) {
    startForm.mapId = list.length ? list[0].id : '';
  }
}, { immediate: true, deep: true });

watch(() => active.value && active.value.id, (id) => {
  if (!id) return;
  encounterEdit.name = active.value.name || '';
  encounterEdit.reward = active.value.reward ? cloneReward(active.value.reward) : emptyReward();
  if (active.value.round === 0) endOutcome.value = 'victory';
  window.setTimeout(loadHistory, 0);
});

watch(() => activeMap.value && `${activeMap.value.widthCells}x${activeMap.value.heightCells}`, () => {
  if (activeMap.value && monsterAdd.x >= activeMap.value.widthCells) monsterAdd.x = 0;
  if (activeMap.value && monsterAdd.y >= activeMap.value.heightCells) monsterAdd.y = 0;
});

onMounted(() => {
  loadHistory();
});

async function loadHistory() {
  if (!current.value) return;
  historyError.value = '';
  try {
    const result = await api.rooms.listEncounters(current.value.room.id);
    encounterHistory.value = Array.isArray(result.encounters) ? result.encounters : [];
  } catch (e) {
    historyError.value = '读取遭遇历史失败';
  }
}

async function submitStartEncounter() {
  localError.value = '';
  if (!isOwner.value) return;
  if (!startForm.name.trim()) {
    localError.value = '请输入遭遇名称。';
    return;
  }
  if (!startForm.mapId) {
    localError.value = '请选择战斗地图（battle）。';
    return;
  }
  const response = await mutateRoom('开始遭遇', ({ revision, roomId }) => (
    api.rooms.startEncounter(roomId, {
      revision,
      name: startForm.name.trim(),
      mapId: startForm.mapId,
      reward: cloneReward(startForm.reward),
    })
  ), { successMessage: '遭遇已开始，房间进入战斗模式，所有角色动态对象已加入友方。' });
  if (response) {
    startForm.name = '';
    startForm.reward = emptyReward();
    await loadHistory();
  }
}

async function submitAddMonster() {
  localError.value = '';
  if (!isOwner.value || !active.value || !activeMap.value) return;
  if (!monsterAdd.templateId) {
    localError.value = '请选择怪物预设。';
    return;
  }
  const maxX = activeMap.value.widthCells - 1;
  const maxY = activeMap.value.heightCells - 1;
  const x = toInteger(monsterAdd.x, -1);
  const y = toInteger(monsterAdd.y, -1);
  if (x < 0 || x > maxX || y < 0 || y > maxY) {
    localError.value = `坐标必须在地图边界内：x 0–${maxX}，y 0–${maxY}。允许与其他单位同格。`;
    return;
  }
  const payload = {
    templateId: monsterAdd.templateId,
    x,
    y,
    team: monsterAdd.team,
  };
  if (monsterAdd.name.trim()) payload.name = monsterAdd.name.trim();
  const response = await mutateRoom('添加怪物到遭遇', ({ revision }) => (
    api.rooms.addMonsterToEncounter(active.value.id, { revision, ...payload })
  ), { successMessage: '怪物已从预设复制并加入遭遇。' });
  if (response) {
    monsterAdd.name = '';
    await loadHistory();
  }
}

async function placeUnit(combatant, rawX, rawY) {
  localError.value = '';
  if (!active.value || !activeMap.value || !combatant) return;
  if (!canControlCombatant(combatant)) {
    localError.value = '只有主持人或该单位的控制者可以放置/移动它。';
    return;
  }
  const maxX = activeMap.value.widthCells - 1;
  const maxY = activeMap.value.heightCells - 1;
  const x = toInteger(rawX, -1);
  const y = toInteger(rawY, -1);
  if (x < 0 || x > maxX || y < 0 || y > maxY) {
    localError.value = `坐标超出地图边界：x 0–${maxX}，y 0–${maxY}。允许与其他单位同格。`;
    return;
  }
  const response = await mutateRoom(`放置 / 移动 ${combatant.name}`, ({ revision }) => (
    api.rooms.placeCombatant(active.value.id, combatant.actorId, { revision, x, y })
  ), { successMessage: `${combatant.name} 已放置到 (${x}, ${y})，允许多个单位同格。` });
  if (response) pendingPlacementActorId.value = '';
}

async function placeFromDraft(combatant) {
  const draft = positionDraft[combatant.actorId] || { x: 0, y: 0 };
  await placeUnit(combatant, draft.x, draft.y);
}

function startGridPlacement(combatant) {
  localError.value = '';
  pendingPlacementActorId.value = combatant.actorId;
  selectedCombatantId.value = combatant.actorId;
}

function onMapClick(event) {
  if (!pendingPlacementActorId.value || !activeMap.value || !active.value) return;
  const combatant = activeCombatants.value.find((c) => c.actorId === pendingPlacementActorId.value);
  if (!combatant) {
    pendingPlacementActorId.value = '';
    return;
  }
  const rect = event.currentTarget.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const x = Math.min(activeMap.value.widthCells - 1, Math.max(0, Math.floor(
    ((event.clientX - rect.left) / rect.width) * activeMap.value.widthCells,
  )));
  const y = Math.min(activeMap.value.heightCells - 1, Math.max(0, Math.floor(
    ((event.clientY - rect.top) / rect.height) * activeMap.value.heightCells,
  )));
  placeUnit(combatant, x, y);
}

function selectToken(token) {
  selectedCombatantId.value = token.actorId;
}

async function rollInitiative() {
  localError.value = '';
  if (!isOwner.value || !active.value) return;
  const response = await mutateRoom('投先攻', ({ revision }) => (
    api.rooms.rollInitiative(active.value.id, { revision })
  ), { successMessage: '先攻已投掷并排序，遭遇进入第 1 轮。' });
  if (response) await loadHistory();
}

async function nextTurn() {
  localError.value = '';
  if (!isOwner.value || !active.value) return;
  const response = await mutateRoom('下一回合', ({ revision }) => (
    api.rooms.nextTurn(active.value.id, { revision })
  ), { successMessage: '已推进到下一行动者 / 下一轮。' });
  if (response) await loadHistory();
}

async function endEncounter() {
  localError.value = '';
  if (!isOwner.value || !active.value) return;
  const outcome = endOutcome.value;
  if (!window.confirm(`确定以「${OUTCOME_LABELS[outcome] || outcome}」结束当前遭遇吗？结束后返回探索模式${outcome === 'victory' ? '，并自动生成待处理奖励账目' : ''}。`)) return;
  const response = await mutateRoom('结束遭遇', ({ revision }) => (
    api.rooms.endEncounter(active.value.id, { revision, outcome })
  ), { successMessage: outcome === 'victory' ? '遭遇胜利结束，已生成待处理奖励。' : '遭遇已结束，房间回到探索模式。' });
  if (response) {
    pendingPlacementActorId.value = '';
    selectedCombatantId.value = '';
    await loadHistory();
  }
}

async function saveEncounterEdit() {
  localError.value = '';
  if (!isOwner.value || !active.value) return;
  if (!encounterEdit.name.trim()) {
    localError.value = '遭遇名称不能为空。';
    return;
  }
  const response = await mutateRoom('修改进行中遭遇', ({ revision }) => (
    api.rooms.updateEncounter(active.value.id, {
      revision,
      name: encounterEdit.name.trim(),
      reward: cloneReward(encounterEdit.reward),
    })
  ), { successMessage: '遭遇名称 / 奖励配置已更新。' });
  if (response) await loadHistory();
}

async function submitAttack() {
  localError.value = '';
  if (!active.value) return;
  if (!attackForm.attackerId || !attackForm.targetActorId) {
    localError.value = '请选择攻击者与目标。';
    return;
  }
  if (!attackForm.attackKey) {
    localError.value = '请选择攻击配置；如果攻击者为空，请确认其 attacks 列表。';
    return;
  }
  if (attackForm.attackerId === attackForm.targetActorId) {
    localError.value = '单位不能攻击自己。';
    return;
  }
  const parsed = parseAttackKey(attackForm.attackKey);
  await mutateRoom('自动攻击结算', ({ revision }) => (
    api.rooms.attack(active.value.id, {
      revision,
      actorId: attackForm.attackerId,
      targetActorId: attackForm.targetActorId,
      attackKind: parsed.attackKind,
      attackId: parsed.attackId,
    })
  ), { successMessage: '自动攻击已结算，完整结果见右侧「结算记录」。' });
}

function historyRewardText(encounter) {
  return encounter && encounter.reward ? rewardSummaryText(encounter.reward) : '—';
}
</script>

<template>
  <div v-if="current" class="adv-tab-pane">
    <p v-if="localError" class="adv-alert adv-alert-error">{{ localError }}</p>

    <!-- 没有 active 遭遇：开始遭遇 -->
    <section v-if="!active" class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>{{ isOwner ? '开始战斗遭遇' : '当前没有进行中的遭遇' }}</h2>
          <p class="adv-hint">
            {{ isOwner
              ? '房主选择一张 battle 地图开始遭遇。开始后房间进入 combat 模式，所有 kind=character 的动态对象会自动加入为友方参战者；初始坐标为空，需放置。'
              : '只有房主可以开始战斗遭遇；你可以查看下方历史遭遇与角色状态。' }}
          </p>
        </div>
        <span class="adv-badge" :class="room && room.mode === 'combat' ? 'adv-badge-danger' : 'adv-badge-ok'">
          {{ room && room.mode === 'combat' ? '战斗模式' : '探索模式' }}
        </span>
      </div>

      <template v-if="isOwner">
        <div v-if="!battleMaps.length" class="adv-state-box adv-empty">
          <strong>还没有可用的战斗地图</strong>
          <span>请先到「地图」上传一张 battle 类型地图并填写宽高格数。</span>
          <button type="button" class="adv-btn primary small" @click="emit('navigate', 'maps')">前往地图管理</button>
        </div>
        <form v-else class="adv-form" @submit.prevent="submitStartEncounter">
          <div class="adv-form-grid two">
            <label class="adv-field">
              <span>遭遇名称 *</span>
              <input v-model="startForm.name" class="adv-input" type="text" placeholder="例如：地下迷宫 · 苏醒的兽群" />
            </label>
            <label class="adv-field">
              <span>战斗地图（battle）*</span>
              <select v-model="startForm.mapId" class="adv-input">
                <option v-for="map in battleMaps" :key="map.id" :value="map.id">
                  {{ map.name }} · {{ map.widthCells }} × {{ map.heightCells }} 格
                </option>
              </select>
            </label>
          </div>
          <details class="adv-details">
            <summary>遭遇胜利奖励（可选，结束后自动生成 pending 账目）</summary>
            <RewardFields v-model="startForm.reward" label="遭遇奖励" />
          </details>
          <div class="adv-actions">
            <button type="submit" class="adv-btn primary" :disabled="roomState.busy">
              {{ roomState.busy ? '开始中…' : '开始遭遇并进入战斗模式' }}
            </button>
            <span class="adv-hint">当前将自动加入 {{ allActors.filter((actor) => actor.kind === 'character').length }} 个角色动态对象。</span>
          </div>
        </form>
      </template>
    </section>

    <!-- 有 active 遭遇 -->
    <section v-if="active" class="adv-panel adv-encounter-panel">
      <div class="adv-panel-head">
        <div>
          <span class="adv-eyebrow">当前进行中的遭遇</span>
          <h2>{{ active.name }}</h2>
          <p class="adv-hint">
            status {{ active.status }} · 第 {{ active.round }} 轮 ·
            当前行动者：{{ currentCombatant ? currentCombatant.name : '尚未投先攻' }} ·
            战斗地图：{{ active.map ? `${active.map.name}（${active.map.widthCells} × ${active.map.heightCells} 格）` : '—' }}
          </p>
        </div>
        <span class="adv-badge adv-badge-danger">战斗模式</span>
      </div>

      <div class="adv-toolbar-row">
        <template v-if="isOwner">
          <button type="button" class="adv-btn primary small" :disabled="roomState.busy" @click="rollInitiative">
            投先攻（D10 + 先攻调整）
          </button>
          <button type="button" class="adv-btn ghost small" :disabled="roomState.busy" @click="nextTurn">
            下一回合 / 下一轮
          </button>
          <label class="adv-inline-field">
            <span>结束结局</span>
            <select v-model="endOutcome" class="adv-input small-input">
              <option value="victory">victory · 胜利</option>
              <option value="defeat">defeat · 失败</option>
              <option value="retreat">retreat · 撤退</option>
              <option value="other">other · 其他</option>
            </select>
          </label>
          <button type="button" class="adv-btn danger-ghost small" :disabled="roomState.busy" @click="endEncounter">
            结束遭遇
          </button>
        </template>
        <span v-else class="adv-hint">投先攻、推进回合与结束遭遇仅房主可操作；你可以查看战斗、放置或移动自己控制的参战角色并执行自动攻击。</span>
      </div>

      <details v-if="isOwner" class="adv-details">
        <summary>修改进行中遭遇名称 / 奖励配置</summary>
        <form class="adv-form" @submit.prevent="saveEncounterEdit">
          <label class="adv-field">
            <span>遭遇名称</span>
            <input v-model="encounterEdit.name" class="adv-input" type="text" :disabled="!isOwner" />
          </label>
          <RewardFields v-model="encounterEdit.reward" label="遭遇奖励配置" :disabled="!isOwner" />
          <button v-if="isOwner" type="submit" class="adv-btn ghost small" :disabled="roomState.busy">保存遭遇修改</button>
        </form>
      </details>

      <div v-if="activeMap" class="adv-battle-map-area">
        <div class="adv-map-toolbar">
          <span>
            坐标从 0 开始，单位占 1×1 格；<b>允许多个单位同格</b>；距离按 Chebyshev（斜向相邻 = 1 格）。
          </span>
          <span v-if="pendingPlacementActorId" class="adv-badge adv-badge-accent">
            点击地图格放置：{{ combatantDisplayName(activeCombatants.find((c) => c.actorId === pendingPlacementActorId)) }}
            <button type="button" class="adv-chip-remove" @click="pendingPlacementActorId = ''">×</button>
          </span>
        </div>

        <div class="adv-map-canvas-shell">
          <div
            class="adv-map-canvas"
            :class="{ 'placing-mode': !!pendingPlacementActorId }"
            :style="canvasStyle"
            @click="onMapClick"
          >
            <img
              v-if="mapImages.urls[activeMap.id]"
              class="adv-battle-bg"
              :src="mapImages.urls[activeMap.id]"
              :alt="activeMap.name || '当前战斗地图'"
              draggable="false"
            />
            <div v-else class="adv-map-placeholder large">
              {{ mapImages.loading[activeMap.id] ? '正在加载战斗地图图片…' : (mapImages.errors[activeMap.id] || '战斗地图图片不可用') }}
            </div>
            <div class="adv-map-gridlines"></div>

            <button
              v-for="token in placedTokens"
              :key="token.id"
              type="button"
              class="adv-token"
              :class="{
                selected: token.actorId === selectedCombatantId,
                current: token.id === active.currentCombatantId,
                dead: token.dead,
                enemy: token.team === 'enemy',
                neutral: token.team === 'neutral',
                stacked: token.stackCount > 1,
              }"
              :style="{
                left: `${token.leftPct}%`,
                top: `${token.topPct}%`,
                '--token-color': token.color || (token.team === 'enemy' ? '#e5574f' : '#6f8dff'),
              }"
              :title="`${token.name}（${TEAM_LABELS[token.team] || token.team}）@ (${token.x}, ${token.y})${token.dead ? ' · 死亡' : ''}${token.unconscious ? ' · 昏厥' : ''}`"
              @click.stop="selectToken(token)"
            >
              <span class="adv-token-icon">{{ token.icon || token.name.slice(0, 1) }}</span>
              <span class="adv-token-name">{{ token.name }}</span>
              <span v-if="token.stackCount > 1" class="adv-token-stack">{{ token.stackCount }}</span>
            </button>
          </div>
        </div>

        <div v-if="selectedCombatant" class="adv-cell-info">
          <b>已选中：{{ selectedCombatant.name }}</b>
          <span>队伍 {{ TEAM_LABELS[selectedCombatant.team] || selectedCombatant.team }}</span>
          <span>坐标 {{ selectedCombatant.x == null ? '未放置' : `(${selectedCombatant.x}, ${selectedCombatant.y})` }}</span>
          <span>先攻 {{ selectedCombatant.initiative ?? '未投' }}</span>
          <span v-if="selectedCombatant.dead" class="adv-text-danger">死亡</span>
          <span v-if="selectedCombatant.unconscious" class="adv-text-warn">昏厥</span>
        </div>
      </div>
    </section>

    <section v-if="active" class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>参战单位与位置 <small>{{ activeCombatants.length }} 个</small></h2>
          <p class="adv-hint">投先攻前可添加怪物；投先攻后按总值降序、调整值降序、actorId 字典序行动。主持人和控制者都可以移动各自单位，同格不会在前端被禁止。</p>
        </div>
        <button v-if="isOwner && activeCombatants.some((c) => c.x != null)" type="button" class="adv-btn ghost small" @click="selectedCombatantId = ''">
          清除选中
        </button>
      </div>

      <form v-if="isOwner && active.round === 0" class="adv-form adv-inline-panel" @submit.prevent="submitAddMonster">
        <div class="adv-subpanel-head">
          <b>从怪物预设加入参战者</b>
          <span class="adv-hint">投先攻后将不能再添加怪物。</span>
        </div>
        <div class="adv-form-grid five">
          <label class="adv-field">
            <span>怪物预设 templateId *</span>
            <select v-model="monsterAdd.templateId" class="adv-input">
              <option value="">— 请选择 —</option>
              <option v-for="monster in monsterPresets" :key="monster.id" :value="monster.id">
                {{ monster.icon || '👹' }} {{ monster.name }}（HP {{ monster.maxHp }} / 防 {{ monster.armor }}）
              </option>
            </select>
          </label>
          <label class="adv-field">
            <span>x（0–{{ activeMap ? activeMap.widthCells - 1 : 0 }}）</span>
            <input v-model.number="monsterAdd.x" class="adv-input" type="number" min="0" :max="activeMap ? activeMap.widthCells - 1 : 0" step="1" />
          </label>
          <label class="adv-field">
            <span>y（0–{{ activeMap ? activeMap.heightCells - 1 : 0 }}）</span>
            <input v-model.number="monsterAdd.y" class="adv-input" type="number" min="0" :max="activeMap ? activeMap.heightCells - 1 : 0" step="1" />
          </label>
          <label class="adv-field">
            <span>team</span>
            <select v-model="monsterAdd.team" class="adv-input">
              <option value="enemy">enemy · 敌方</option>
              <option value="party">party · 友方</option>
              <option value="neutral">neutral · 中立</option>
            </select>
          </label>
          <label class="adv-field">
            <span>name（可选）</span>
            <input v-model="monsterAdd.name" class="adv-input" type="text" placeholder="默认同预设名" />
          </label>
        </div>
        <div class="adv-actions">
          <button type="submit" class="adv-btn primary small" :disabled="roomState.busy || !monsterPresets.length">
            添加怪物到遭遇
          </button>
          <span v-if="!monsterPresets.length" class="adv-hint">房间还没有怪物预设，请先到「怪物预设」创建。</span>
        </div>
      </form>

      <div v-if="!sortedCombatants.length" class="adv-state-box adv-empty">
        <strong>遭遇里还没有参战者</strong>
        <span>开始遭遇会自动加入角色动态对象；也可以让房主从怪物预设添加怪物。</span>
      </div>

      <div v-else class="adv-combatant-list">
        <article
          v-for="(combatant, index) in sortedCombatants"
          :key="combatant.id"
          class="adv-combatant-row"
          :class="{
            current: combatant.id === active.currentCombatantId,
            selected: combatant.actorId === selectedCombatantId,
            dead: combatant.dead,
          }"
        >
          <div class="adv-combatant-main">
            <span class="adv-combatant-order">{{ index + 1 }}</span>
            <span class="adv-avatar sm" :style="{ background: combatant.color || undefined }">
              {{ combatant.icon || combatant.name.slice(0, 1) }}
            </span>
            <div>
              <b>{{ combatant.name }}</b>
              <div class="adv-hint">
                <span class="adv-badge small" :class="combatant.team === 'enemy' ? 'adv-badge-danger' : (combatant.team === 'neutral' ? '' : 'adv-badge-accent')">
                  {{ TEAM_LABELS[combatant.team] || combatant.team }}
                </span>
                {{ combatantKindLabel(combatant) }} ·
                先攻 {{ combatant.initiative ?? '未投' }}（+{{ combatant.initiativeBonus }}） ·
                坐标 {{ combatant.x == null ? '未放置' : `(${combatant.x}, ${combatant.y})` }}
              </div>
            </div>
          </div>
          <div class="adv-combatant-flags">
            <span v-if="combatant.id === active.currentCombatantId" class="adv-badge adv-badge-accent">当前行动者</span>
            <span v-if="combatant.dead" class="adv-badge adv-badge-danger">死亡</span>
            <span v-if="combatant.unconscious" class="adv-badge adv-badge-warn">昏厥</span>
          </div>
          <div v-if="canControlCombatant(combatant)" class="adv-combatant-controls">
            <label class="adv-mini-field">
              <span>x</span>
              <input
                v-model.number="positionDraft[combatant.actorId].x"
                class="adv-input small-input"
                type="number"
                min="0"
                :max="activeMap ? activeMap.widthCells - 1 : 0"
                step="1"
              />
            </label>
            <label class="adv-mini-field">
              <span>y</span>
              <input
                v-model.number="positionDraft[combatant.actorId].y"
                class="adv-input small-input"
                type="number"
                min="0"
                :max="activeMap ? activeMap.heightCells - 1 : 0"
                step="1"
              />
            </label>
            <button type="button" class="adv-btn ghost small" :disabled="roomState.busy" @click="placeFromDraft(combatant)">
              坐标放置 / 移动
            </button>
            <button type="button" class="adv-btn ghost small" :disabled="roomState.busy" @click="startGridPlacement(combatant)">
              点击地图放置
            </button>
          </div>
          <div v-else class="adv-hint">只有房主或控制者可移动该单位。</div>
        </article>
      </div>
    </section>

    <section v-if="active" class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>自动攻击结算</h2>
          <p class="adv-hint">选择攻击者、攻击配置与目标，后端会自动校验射程并结算 d10 骰池、附加成功、伤害上限、临时生命与 B/L/A 转换，结果立即写回目标状态。</p>
        </div>
      </div>

      <div v-if="!controllableCombatants.length" class="adv-state-box">
        当前没有你可控制的已放置/未死亡参战单位。房主可操作所有单位；成员只能用自己的角色对象发起攻击。
      </div>
      <form v-else class="adv-form" @submit.prevent="submitAttack">
        <div class="adv-form-grid three">
          <label class="adv-field">
            <span>攻击者 actorId *</span>
            <select v-model="attackForm.attackerId" class="adv-input">
              <option v-for="combatant in controllableCombatants" :key="combatant.actorId" :value="combatant.actorId">
                {{ combatant.name }} · {{ TEAM_LABELS[combatant.team] || combatant.team }} · {{ combatant.x == null ? '未放置' : `(${combatant.x}, ${combatant.y})` }}
              </option>
            </select>
          </label>
          <label class="adv-field">
            <span>攻击配置（kind + id）*</span>
            <select v-model="attackForm.attackKey" class="adv-input">
              <option v-if="!attackerAttacks.length" value="">该对象没有攻击配置</option>
              <option v-for="attack in attackerAttacks" :key="attackKey(attack)" :value="attackKey(attack)">
                {{ attack.name || attack.id }} · {{ attack.kind }} / {{ attack.id }} · dp {{ attack.dp }} · 射程 {{ attack.rangeCells }} 格 · 附加 {{ attack.extraSuccess }} · 上限 {{ attack.damageCap ?? '不截断' }} · {{ attack.severity }}
              </option>
            </select>
          </label>
          <label class="adv-field">
            <span>目标 actorId *</span>
            <select v-model="attackForm.targetActorId" class="adv-input">
              <option v-if="!attackTargets.length" value="">没有可选目标</option>
              <option v-for="combatant in attackTargets" :key="combatant.actorId" :value="combatant.actorId">
                {{ combatant.name }} · {{ TEAM_LABELS[combatant.team] || combatant.team }} · {{ combatant.x == null ? '未放置' : `(${combatant.x}, ${combatant.y})` }}
              </option>
            </select>
          </label>
        </div>
        <div class="adv-attack-preview">
          <span v-if="attackerCombatant && targetCombatant && attackerCombatant.x != null && targetCombatant.x != null">
            当前 Chebyshev 距离：<b>{{ attackDistance }} 格</b>
          </span>
          <span v-else>攻击者或目标尚未放置到战斗地图，后端会拒绝攻击；请先在上方放置单位。</span>
          <span v-if="attackForm.attackKey" class="adv-hint">
            选择：{{ parseAttackKey(attackForm.attackKey).attackKind }} / {{ parseAttackKey(attackForm.attackKey).attackId }}
          </span>
        </div>
        <div class="adv-actions">
          <button
            type="submit"
            class="adv-btn primary"
            :disabled="roomState.busy || !attackForm.attackerId || !attackForm.targetActorId || !attackForm.attackKey"
          >{{ roomState.busy ? '结算中…' : '发起自动攻击' }}</button>
          <span class="adv-hint">后端返回的 dice、rolledSuccesses、extraSuccessApplied、attackDp、targetArmor、finalDp、rawDamage、targetBefore/After、dead/unconscious 等完整结果会显示在右侧结算记录。</span>
        </div>
      </form>
    </section>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>遭遇历史 <small>{{ encounterHistory.length }} 条</small></h2>
          <p class="adv-hint">
            {{ isOwner ? '包括进行中与已结束的遭遇、参战者与奖励配置。' : '包括进行中与已结束的遭遇与参战者记录。' }}
          </p>
        </div>
        <button type="button" class="adv-btn ghost small" @click="loadHistory">刷新遭遇历史</button>
      </div>
      <p v-if="historyError" class="adv-alert adv-alert-error">{{ historyError }}</p>
      <div v-if="!encounterHistory.length" class="adv-state-box">暂无遭遇历史。</div>
      <div v-else class="adv-history-list">
        <article v-for="encounter in encounterHistory" :key="encounter.id" class="adv-history-item">
          <div class="adv-history-head">
            <b>{{ encounter.name }}</b>
            <span class="adv-badge" :class="encounter.status === 'active' ? 'adv-badge-danger' : ''">
              {{ encounter.status === 'active' ? '进行中' : '已结束' }}
            </span>
            <span v-if="encounter.outcome" class="adv-badge">
              {{ OUTCOME_LABELS[encounter.outcome] || encounter.outcome }}
            </span>
            <span class="adv-hint">第 {{ encounter.round }} 轮 · 创建于 {{ formatDateText(encounter.createdAt) }}</span>
          </div>
          <p class="adv-hint">
            遭遇 ID：<code>{{ encounter.id }}</code> · 地图 {{ encounter.mapId }} · 参战者 {{ (encounter.combatants || []).length }} 个
            <template v-if="encounter.endedAt"> · 结束于 {{ formatDateText(encounter.endedAt) }}</template>
          </p>
          <p v-if="isOwner && encounter.reward" class="adv-hint">奖励配置：{{ historyRewardText(encounter) }}</p>
        </article>
      </div>
    </section>
  </div>
</template>
