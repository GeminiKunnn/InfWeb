<script setup>
import { computed, reactive, ref, watch } from 'vue';
import RewardFields from './RewardFields.vue';
import { api } from '../js/backend-api.js';
import { backend, mutateRoom, roomState } from '../js/room-store.js';
import { ensureMapImage, mapImages } from '../js/map-images.js';
import {
  ACTION_COST_LABELS,
  actionConversionHint,
  allCombatantsPlaced,
  attackKey,
  canActAsCurrent,
  chebyshevDistance,
  cloneReward,
  combatantDistance,
  diceRollInputSummary,
  diceRollModeLabel,
  diceRollTitle,
  elevationFillColor,
  emptyReward,
  footprintDistanceToCell,
  footprintSummary,
  formatDistanceLabel,
  friendlyError,
  isActionCostAvailable,
  isAttackTargetAllowed,
  isCombatantPlaced,
  isFootprintInsideMap,
  occupiedCellsFor,
  OUTCOME_LABELS,
  parseAttackKey,
  resolveCombatantFootprint,
  RULEBOOK_COMBAT_ACTIONS,
  TARGET_SCOPE_LABELS,
  TEAM_LABELS,
  TURN_ACTION_LABELS,
  toInteger,
} from '../js/room-utils.js';

const emit = defineEmits(['navigate']);

const ACTION_KEYS = ['standard', 'move', 'swift', 'reaction'];

const current = computed(() => roomState.current);
const room = computed(() => current.value && current.value.room);
const isOwner = computed(() => !!(
  current.value && backend.user && room.value && room.value.ownerUserId === backend.user.id
));
const allActors = computed(() => (Array.isArray(current.value?.actors) ? current.value.actors : []));
const actorById = computed(() => Object.fromEntries(allActors.value.map((actor) => [actor.id, actor])));
const memberNames = computed(() => new Map(
  (Array.isArray(current.value?.members) ? current.value.members : [])
    .map((member) => [member.userId, member.username]),
));
const maps = computed(() => (isOwner.value && Array.isArray(current.value?.maps) ? current.value.maps : []));
const battleMaps = computed(() => maps.value.filter((map) => map.kind === 'battle'));
const monsterPresets = computed(() => (
  isOwner.value && Array.isArray(current.value?.monsters) ? current.value.monsters : []
));

const active = computed(() => (current.value ? current.value.activeEncounter : null));
const setup = computed(() => (isOwner.value && current.value ? current.value.setupEncounter : null));
const activeMap = computed(() => (active.value ? active.value.map : null));
const setupMap = computed(() => (setup.value ? setup.value.map : null));
const activeGridScale = computed(() => (activeMap.value?.gridScale === 2 ? 2 : 1));
const setupGridScale = computed(() => (setupMap.value?.gridScale === 2 ? 2 : 1));
const activeCombatants = computed(() => (
  Array.isArray(active.value?.combatants) ? active.value.combatants : []
));
const setupCombatants = computed(() => (
  Array.isArray(setup.value?.combatants) ? setup.value.combatants : []
));
const turnOrder = computed(() => (Array.isArray(active.value?.turnOrder) ? active.value.turnOrder : []));
const diceRolls = computed(() => (Array.isArray(active.value?.diceRolls) ? active.value.diceRolls : []));
const diceRollsNewest = computed(() => [...diceRolls.value].reverse());
const markers = computed(() => (Array.isArray(active.value?.markers) ? active.value.markers : []));

const currentCombatant = computed(() => {
  if (!active.value) return null;
  const list = activeCombatants.value;
  return list.find((c) => c.id === active.value.currentCombatantId) || list.find((c) => c.isCurrent) || null;
});
const currentActor = computed(() => (currentCombatant.value ? actorById.value[currentCombatant.value.actorId] : null));
const canAct = computed(() => canActAsCurrent(currentCombatant.value, backend.user?.id, isOwner.value));
const actions = computed(() => currentCombatant.value?.actions || {});
const available = computed(() => currentCombatant.value?.availableActions || {});
const currentAttacks = computed(() => (currentActor.value ? currentActor.value.attacks || [] : []));
const selectedAttack = computed(() => (
  currentAttacks.value.find((attack) => attackKey(attack) === attackForm.attackKey) || null
));
const selectedAttackCost = computed(() => selectedAttack.value?.actionCost || 'standard');
const selectedAttackScope = computed(() => selectedAttack.value?.targetScope || 'any');
const selectedAttackAoeRadius = computed(() => (
  Number.isInteger(selectedAttack.value?.aoeRadius) && selectedAttack.value.aoeRadius >= 1
    ? selectedAttack.value.aoeRadius
    : 0
));
const selectedAttackTargetMode = computed(() => (
  selectedAttackAoeRadius.value >= 1 || selectedAttack.value?.targetMode === 'cell' ? 'cell' : 'unit'
));
const aoePreviewTargets = computed(() => {
  if (selectedAttackTargetMode.value !== 'cell' || !attackForm.targetCell || !currentCombatant.value) return [];
  const radius = selectedAttackAoeRadius.value;
  const scope = selectedAttackScope.value;
  const scale = activeGridScale.value;
  return activeCombatants.value.filter((c) => {
    if (c.dead || !isCombatantPlaced(c)) return false;
    const distSub = footprintDistanceToCell(c, attackForm.targetCell, scale);
    if (distSub === null || distSub > radius * scale) return false;
    const same = c.actorId === currentCombatant.value.actorId;
    if (scope === 'self') return same;
    if (scope === 'enemy') return !same && c.team !== currentCombatant.value.team;
    if (scope === 'ally') return c.team === currentCombatant.value.team;
    return true;
  });
});
const canUseSelectedAttack = computed(() => isActionCostAvailable(available.value, selectedAttackCost.value));
const attackConversionHint = computed(() => actionConversionHint(actions.value, selectedAttackCost.value));
const attackTargets = computed(() => activeCombatants.value.filter((c) => (
  !c.dead && isAttackTargetAllowed(currentCombatant.value, c, selectedAttackScope.value)
)));
const selectedTargetCombatant = computed(() => (
  attackTargets.value.find((c) => c.actorId === attackForm.targetActorId) || null
));
const selectedTargetDistance = computed(() => {
  if (!currentCombatant.value || !isCombatantPlaced(currentCombatant.value)) return null;
  const scale = activeGridScale.value;
  if (selectedAttackTargetMode.value === 'cell') {
    if (!attackForm.targetCell) return null;
    const sub = footprintDistanceToCell(currentCombatant.value, attackForm.targetCell, scale);
    return sub === null ? null : sub / scale;
  }
  if (!selectedTargetCombatant.value || !isCombatantPlaced(selectedTargetCombatant.value)) return null;
  const dist = combatantDistance(currentCombatant.value, selectedTargetCombatant.value, scale);
  return dist ? dist.meters : null;
});
const currentActorPools = computed(() => (
  Array.isArray(currentActor.value?.state?.energyPools) ? currentActor.value.state.energyPools : []
));
const currentActorWillpower = computed(() => currentActor.value?.state?.willpower || null);

const setupUnplaced = computed(() => setupCombatants.value.filter((c) => !isCombatantPlaced(c)));
const setupAllPlaced = computed(() => allCombatantsPlaced(setupCombatants.value));
const setupActorIds = computed(() => new Set(setupCombatants.value.map((c) => c.actorId)));
const availableSetupCharacters = computed(() => allActors.value.filter((actor) => (
  actor.kind === 'character' && !setupActorIds.value.has(actor.id)
)));

const localError = ref('');
const startForm = reactive({ name: '', mapId: '', reward: emptyReward() });
const setupCharTeam = ref('party');
const monsterAdd = reactive({ templateId: '', team: 'enemy', name: '' });
const endOutcome = ref('victory');
const attackForm = reactive({ targetActorId: '', attackKey: '', targetCell: null });
// 通用攻击选项扩展预留态（意志力、额外能量池、留手等后续接入后端时直接复用）
const attackOptions = reactive({
  useWillpower: false,
  energyPoolId: '',
  energySpend: 0,
  pullPunch: false,
});
const encounterEdit = reactive({ name: '', reward: emptyReward() });
const moveMode = ref(false);
const conversionNote = ref('');
const activeTool = ref('');
const measure = reactive({ from: null, to: null, result: null, pending: false });
const markerForm = reactive({ label: '', color: '#ffd166' });
const rollForm = reactive({
  mode: 'sum', label: '', count: 1, sides: 10, modifier: 0, explodeOn: 10,
});
const lastRoll = ref(null);
const startSummary = ref('');
const canvasRef = ref(null);
const draggingActorId = ref('');
const dragOverCell = ref(null);
const selectedSetupActorId = ref('');

const setupCanvasStyle = computed(() => canvasStyleFor(setupMap.value));
const activeCanvasStyle = computed(() => canvasStyleFor(activeMap.value));
const measurePoints = computed(() => {
  const points = [];
  if (measure.from) points.push({ key: 'from', label: '起', x: measure.from.x, y: measure.from.y });
  if (measure.to) points.push({ key: 'to', label: '终', x: measure.to.x, y: measure.to.y });
  return points;
});
const moveConversionHint = computed(() => actionConversionHint(actions.value, 'move'));
const lastRollResult = computed(() => (
  lastRoll.value && lastRoll.value.result ? lastRoll.value.result : null
));

const setupTokens = computed(() => tokenLayout(setupCombatants.value, setupMap.value));
const activeTokens = computed(() => tokenLayout(activeCombatants.value, activeMap.value));

function elevationCellsFor(map) {
  if (!map || !map.elevation || typeof map.elevation !== 'object') return [];
  const width = Math.max(1, map.widthCells);
  const height = Math.max(1, map.heightCells);
  const out = [];
  for (const [key, rawVal] of Object.entries(map.elevation)) {
    const val = toInteger(rawVal, 0);
    if (val === 0) continue;
    const parts = key.split(',').map(Number);
    if (parts.length !== 2 || !Number.isInteger(parts[0]) || !Number.isInteger(parts[1])) continue;
    const [x, y] = parts;
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    out.push({
      key,
      x,
      y,
      val,
      style: {
        left: `${(x / width) * 100}%`,
        top: `${(y / height) * 100}%`,
        width: `${100 / width}%`,
        height: `${100 / height}%`,
        backgroundColor: elevationFillColor(val),
      },
    });
  }
  return out;
}

const setupElevationCells = computed(() => elevationCellsFor(setupMap.value));
const activeElevationCells = computed(() => elevationCellsFor(activeMap.value));

const draggingCombatant = computed(() => {
  if (!draggingActorId.value) return null;
  const list = setup.value ? setupCombatants.value : activeCombatants.value;
  return list.find((c) => c.actorId === draggingActorId.value) || null;
});

function dragPreviewFor(map) {
  if (!map || !dragOverCell.value) return { cells: [], invalid: false };
  const scale = map.gridScale === 2 ? 2 : 1;
  const fp = draggingCombatant.value
    ? resolveCombatantFootprint(draggingCombatant.value, scale)
    : [{ dx: 0, dy: 0 }];
  const invalid = !isFootprintInsideMap(dragOverCell.value, fp, map);
  const width = Math.max(1, map.widthCells);
  const height = Math.max(1, map.heightCells);
  const cells = fp
    .map((c) => ({ x: dragOverCell.value.x + c.dx, y: dragOverCell.value.y + c.dy }))
    .filter((c) => c.x >= 0 && c.y >= 0 && c.x < width && c.y < height)
    .map((c) => ({
      key: `${c.x},${c.y}`,
      style: cellBoxStyle(map, c),
    }));
  return { cells, invalid };
}

const setupDragPreview = computed(() => dragPreviewFor(setupMap.value));
const activeDragPreview = computed(() => dragPreviewFor(activeMap.value));

function canvasStyleFor(map) {
  if (!map) return {};
  const width = Math.max(1, map.widthCells);
  const height = Math.max(1, map.heightCells);
  const ratio = width / height;
  return {
    aspectRatio: `${width} / ${height}`,
    width: `min(100%, calc(68vh * ${ratio}))`,
    '--cols': width,
    '--rows': height,
  };
}

function tokenLayout(list, map) {
  if (!map) return [];
  const width = Math.max(1, map.widthCells);
  const height = Math.max(1, map.heightCells);
  const scale = map.gridScale === 2 ? 2 : 1;
  const offsets = [
    [0, 0], [0.24, 0.14], [-0.24, 0.14], [0.14, -0.24], [-0.14, -0.24],
  ];
  const groups = new Map();
  for (const combatant of list) {
    if (combatant.x == null || combatant.y == null) continue;
    let x = combatant.x;
    let y = combatant.y;
    if (draggingActorId.value === combatant.actorId && dragOverCell.value) {
      x = dragOverCell.value.x;
      y = dragOverCell.value.y;
    }
    const fp = resolveCombatantFootprint(combatant, scale);
    const cells = occupiedCellsFor(combatant, scale, { x, y });
    const avgX = cells.reduce((sum, c) => sum + c.x + 0.5, 0) / Math.max(1, cells.length);
    const avgY = cells.reduce((sum, c) => sum + c.y + 0.5, 0) / Math.max(1, cells.length);
    const key = `${avgX.toFixed(2)},${avgY.toFixed(2)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ combatant, x, y, fp, cells, avgX, avgY });
  }
  const tokens = [];
  for (const group of groups.values()) {
    group.forEach(({ combatant, x, y, fp, cells, avgX, avgY }, index) => {
      const offset = offsets[index % offsets.length];
      tokens.push({
        ...combatant,
        z: Number.isInteger(combatant.z) ? combatant.z : 0,
        footprint: fp,
        occupiedCells: cells.map((c) => ({
          key: `${combatant.id}:${c.x},${c.y}`,
          x: c.x,
          y: c.y,
          style: cellBoxStyle(map, c),
        })),
        isMultiCell: cells.length > 1,
        stackIndex: index,
        stackCount: group.length,
        leftPct: ((avgX + offset[0]) / width) * 100,
        topPct: ((avgY + offset[1]) / height) * 100,
      });
    });
  }
  return tokens;
}

function cellFromEvent(event) {
  const map = activeMap.value || setupMap.value;
  const el = canvasRef.value;
  if (!el || !map) return null;
  const rect = el.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  return {
    x: Math.min(map.widthCells - 1, Math.max(0, Math.floor(
      ((event.clientX - rect.left) / rect.width) * map.widthCells,
    ))),
    y: Math.min(map.heightCells - 1, Math.max(0, Math.floor(
      ((event.clientY - rect.top) / rect.height) * map.heightCells,
    ))),
  };
}

function cellBoxStyle(map, cell) {
  if (!map || !cell) return {};
  const width = Math.max(1, map.widthCells);
  const height = Math.max(1, map.heightCells);
  return {
    left: `${(cell.x / width) * 100}%`,
    top: `${(cell.y / height) * 100}%`,
    width: `${100 / width}%`,
    height: `${100 / height}%`,
  };
}

function pointCenterStyle(x, y, map) {
  if (!map || x == null || y == null) return {};
  const width = Math.max(1, map.widthCells);
  const height = Math.max(1, map.heightCells);
  return {
    left: `${((x + 0.5) / width) * 100}%`,
    top: `${((y + 0.5) / height) * 100}%`,
  };
}

function combatantKindLabel(combatant) {
  if (!combatant || combatant.kind !== 'character') return '怪物';
  const actor = actorById.value[combatant.actorId];
  return actor && actor.isNpc ? 'NPC 角色' : '玩家角色';
}

function userName(userId) {
  return memberNames.value.get(userId) || `用户 ${userId}`;
}

function blockLevel(mode) {
  return toInteger(currentActor.value?.blockOptions?.[mode], 0);
}

function resetAttackSelection() {
  if (!currentAttacks.value.some((attack) => attackKey(attack) === attackForm.attackKey)) {
    attackForm.attackKey = currentAttacks.value.length ? attackKey(currentAttacks.value[0]) : '';
  }
  if (!attackTargets.value.some((c) => c.actorId === attackForm.targetActorId)) {
    attackForm.targetActorId = attackTargets.value.length ? attackTargets.value[0].actorId : '';
  }
  if (selectedAttackTargetMode.value !== 'cell') {
    attackForm.targetCell = null;
  }
}

function selectAttackCard(attack) {
  if (!canAct.value || !attack) return;
  localError.value = '';
  attackForm.attackKey = attackKey(attack);
}

function attackTargetModeLabel(attack) {
  if (attack && attack.targetMode === 'cell') return '地图地点 / 范围';
  const scope = (attack && attack.targetScope) || 'any';
  return TARGET_SCOPE_LABELS[scope] || scope;
}

function resetMeasure() {
  measure.from = null;
  measure.to = null;
  measure.result = null;
  measure.pending = false;
}

function toggleTool(tool) {
  activeTool.value = activeTool.value === tool ? '' : tool;
  if (activeTool.value === 'measure') resetMeasure();
}

watch(() => currentCombatant.value && currentCombatant.value.id, () => {
  moveMode.value = false;
  conversionNote.value = '';
  resetAttackSelection();
}, { immediate: true });

watch(() => attackTargets.value.map((c) => c.actorId).join(','), resetAttackSelection);
watch(() => currentAttacks.value.map((attack) => attackKey(attack)).join(','), resetAttackSelection);
watch(() => attackForm.attackKey, resetAttackSelection);

watch(() => active.value && active.value.id, (id) => {
  moveMode.value = false;
  conversionNote.value = '';
  activeTool.value = '';
  resetMeasure();
  if (id) {
    encounterEdit.name = active.value.name || '';
    encounterEdit.reward = active.value.reward ? cloneReward(active.value.reward) : emptyReward();
  } else {
    startSummary.value = '';
  }
}, { immediate: true });

watch(() => activeMap.value && activeMap.value.id, (mapId) => {
  if (mapId) ensureMapImage(mapId);
}, { immediate: true });

watch(() => setupMap.value && setupMap.value.id, (mapId) => {
  if (mapId) ensureMapImage(mapId);
}, { immediate: true });

watch(() => setup.value && setup.value.id, () => {
  selectedSetupActorId.value = '';
});

watch(battleMaps, (list) => {
  if (!list.some((map) => map.id === startForm.mapId)) {
    startForm.mapId = list.length ? list[0].id : '';
  }
}, { immediate: true, deep: true });

function canDragSetup(combatant) {
  return !!(setup.value && isOwner.value && combatant);
}

function canDragActive(combatant) {
  return !!(
    active.value && moveMode.value && canAct.value && available.value.move
    && currentCombatant.value && combatant
    && combatant.actorId === currentCombatant.value.actorId && !combatant.dead
  );
}

function isDraggable(combatant) {
  return setup.value ? canDragSetup(combatant) : canDragActive(combatant);
}

function onTokenDragStart(combatant, event) {
  if (!isDraggable(combatant)) {
    if (event && event.preventDefault) event.preventDefault();
    return;
  }
  selectedSetupActorId.value = '';
  draggingActorId.value = combatant.actorId;
  dragOverCell.value = null;
  if (event && event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', combatant.actorId);
  }
}

function toggleSetupPick(combatant) {
  if (!canDragSetup(combatant)) return;
  selectedSetupActorId.value = selectedSetupActorId.value === combatant.actorId ? '' : combatant.actorId;
}

async function onSetupMapClick(event) {
  if (!setup.value || !isOwner.value || !selectedSetupActorId.value) return;
  const combatant = setupCombatants.value.find((c) => c.actorId === selectedSetupActorId.value);
  const cell = cellFromEvent(event);
  if (!combatant || !cell) return;
  await saveSetupPosition(combatant, cell.x, cell.y);
  selectedSetupActorId.value = '';
}

function onTokenDragEnd() {
  draggingActorId.value = '';
  dragOverCell.value = null;
}

function onMapDragOver(event) {
  if (!draggingActorId.value) return;
  if (event && event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  dragOverCell.value = cellFromEvent(event);
}

async function onMapDrop(event) {
  const actorId = draggingActorId.value
    || (event.dataTransfer && event.dataTransfer.getData('text/plain'));
  draggingActorId.value = '';
  dragOverCell.value = null;
  if (!actorId) return;
  const list = setup.value ? setupCombatants.value : activeCombatants.value;
  const combatant = list.find((c) => c.actorId === actorId);
  const cell = cellFromEvent(event);
  if (!combatant || !cell) return;
  if (setup.value) {
    if (!isOwner.value) return;
    await saveSetupPosition(combatant, cell.x, cell.y);
    return;
  }
  if (active.value && moveMode.value) {
    await submitMove(combatant, cell.x, cell.y);
  }
}

function selectAttackTargetOnMap(token) {
  if (!active.value || !token) return;
  if (activeTool.value === 'measure' || activeTool.value === 'marker') return;
  if (!currentCombatant.value) return;
  if (selectedAttackTargetMode.value === 'cell') {
    if (isCombatantPlaced(token)) {
      attackForm.targetCell = { x: token.x, y: token.y };
      localError.value = '';
    }
    return;
  }
  localError.value = '';
  if (token.dead) {
    localError.value = `${token.name} 已经死亡，无法选为攻击目标。`;
    return;
  }
  if (!isAttackTargetAllowed(currentCombatant.value, token, selectedAttackScope.value)) {
    const scopeText = TARGET_SCOPE_LABELS[selectedAttackScope.value] || selectedAttackScope.value;
    localError.value = `当前攻击「${selectedAttack.value?.name || '攻击'}」目标限制为「${scopeText}」，无法选中 ${token.name}。`;
    return;
  }
  attackForm.targetActorId = token.actorId;
}

function onActiveMapClick(event) {
  if (!active.value) return;
  const cell = cellFromEvent(event);
  if (!cell) return;
  if (activeTool.value === 'measure') {
    handleMeasureClick(cell);
  } else if (activeTool.value === 'marker') {
    addMarkerAt(cell);
  } else if (canAct.value && selectedAttackTargetMode.value === 'cell') {
    localError.value = '';
    attackForm.targetCell = cell;
  }
}

async function handleMeasureClick(cell) {
  localError.value = '';
  if (!measure.from || measure.result) {
    measure.from = cell;
    measure.to = null;
    measure.result = null;
    return;
  }
  measure.to = cell;
  measure.pending = true;
  try {
    measure.result = await api.rooms.measureEncounter(active.value.id, {
      fromX: measure.from.x,
      fromY: measure.from.y,
      toX: cell.x,
      toY: cell.y,
    });
  } catch (e) {
    measure.result = null;
    localError.value = friendlyError(e);
  } finally {
    measure.pending = false;
  }
}

async function addMarkerAt(cell) {
  if (!active.value) return;
  localError.value = '';
  const payload = { x: cell.x, y: cell.y };
  if (markerForm.label.trim()) payload.label = markerForm.label.trim();
  if (markerForm.color.trim()) payload.color = markerForm.color.trim();
  const encounterId = active.value.id;
  await mutateRoom('添加地图标记', ({ revision }) => (
    api.rooms.addEncounterMarker(encounterId, { revision, ...payload })
  ), { successMessage: '地图标记已添加。' });
}

async function removeMarker(marker) {
  if (!active.value || !marker) return;
  if (typeof window !== 'undefined' && !window.confirm(`确定删除地图标记「${marker.label || '标记'}」吗？`)) return;
  const encounterId = active.value.id;
  await mutateRoom('删除地图标记', ({ revision }) => (
    api.rooms.deleteEncounterMarker(encounterId, marker.id, revision)
  ), { successMessage: '地图标记已删除。' });
}

async function submitRoll() {
  localError.value = '';
  if (!active.value) return;
  const mode = rollForm.mode === 'ww' ? 'ww' : 'sum';
  const count = toInteger(rollForm.count, 1);
  if (count < 1 || count > 100) {
    localError.value = '骰子数量需在 1–100 之间。';
    return;
  }
  const label = rollForm.label.trim();
  let payload;
  if (mode === 'ww') {
    const explodeOn = toInteger(rollForm.explodeOn, 10);
    if (explodeOn < 5 || explodeOn > 10) {
      localError.value = '加骰阈值需为 5–10 的整数。';
      return;
    }
    payload = { mode: 'ww', count, explodeOn };
  } else {
    const sides = toInteger(rollForm.sides, 10);
    const modifier = toInteger(rollForm.modifier, 0);
    if (sides < 2 || sides > 1000) {
      localError.value = '骰子面数需在 2–1000 之间。';
      return;
    }
    if (modifier < -1000 || modifier > 1000) {
      localError.value = '调整值需在 -1000–1000 之间。';
      return;
    }
    payload = { mode: 'sum', count, sides, modifier };
  }
  if (label) payload.label = label;
  const encounterId = active.value.id;
  const response = await mutateRoom('共享掷骰', ({ revision }) => (
    api.rooms.rollEncounterDice(encounterId, { revision, ...payload })
  ), { successMessage: '共享掷骰已记录，所有成员可在骰子记录中看到。' });
  if (response) lastRoll.value = response.result?.roll || null;
}

async function submitCreateEncounter() {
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
  const payload = {
    name: startForm.name.trim(),
    mapId: startForm.mapId,
    reward: cloneReward(startForm.reward),
  };
  const response = await mutateRoom('创建战斗初始化', ({ revision, roomId }) => (
    api.rooms.createEncounter(roomId, { revision, ...payload })
  ), { successMessage: '已创建初始化草稿：选择参战单位并拖到地图上，再点击「开始战斗」。' });
  if (response) {
    startForm.name = '';
    startForm.reward = emptyReward();
  }
}

async function submitStartCombat() {
  localError.value = '';
  if (!setup.value || !isOwner.value) return;
  if (!setupCombatants.value.length) {
    localError.value = '请先选择至少一个参战单位。';
    return;
  }
  if (!setupAllPlaced.value) {
    localError.value = `还有 ${setupUnplaced.value.length} 个参战单位尚未放置，请先拖到地图上。`;
    return;
  }
  const encounterId = setup.value.id;
  startSummary.value = '';
  const response = await mutateRoom('开始战斗', ({ revision }) => (
    api.rooms.startCombat(encounterId, revision)
  ), { successMessage: '战斗开始：后端已自动掷先攻并初始化本回合动作资源。' });
  if (!response) return;
  const result = response.result || {};
  const rolls = Array.isArray(result.rolls) ? result.rolls : [];
  const order = Array.isArray(result.order) ? result.order : [];
  const nameOf = (actorId) => {
    const combatant = activeCombatants.value.find((c) => c.actorId === actorId);
    if (combatant) return combatant.name;
    const actor = actorById.value[actorId];
    return actor ? actor.name : actorId;
  };
  const rollText = rolls.map((roll) => (
    `${nameOf(roll.actorId)} ${roll.roll}+${roll.bonus}=${roll.total}`
  )).join('；');
  const orderText = order.map(nameOf).join(' → ');
  startSummary.value = `第 ${result.round ?? 1} 轮开始。${rollText ? `先攻：${rollText}。` : ''}${orderText ? `行动顺序：${orderText}` : ''}`;
  moveMode.value = false;
}

async function saveSetupPosition(combatant, x, y) {
  if (!setup.value || !isOwner.value) return;
  if (combatant.x === x && combatant.y === y) return;
  const fp = resolveCombatantFootprint(combatant, setupGridScale.value);
  if (!isFootprintInsideMap({ x, y }, fp, setupMap.value)) {
    localError.value = `${combatant.name} 的占位形状超出地图边界，请往内侧拖动。`;
    return;
  }
  const encounterId = setup.value.id;
  await mutateRoom('调整初始位置', ({ revision }) => (
    api.rooms.placeCombatant(encounterId, combatant.actorId, { revision, x, y })
  ), { successMessage: `${combatant.name} 的初始位置已保存。` });
}

async function adjustCombatantElevation(combatant, nextZ) {
  localError.value = '';
  const enc = active.value || setup.value;
  if (!enc || !combatant) return;
  const clamped = Math.max(-99, Math.min(99, toInteger(nextZ, 0)));
  if (clamped === (Number.isInteger(combatant.z) ? combatant.z : 0)) return;
  const encounterId = enc.id;
  await mutateRoom('调整单位高度', ({ revision }) => (
    api.rooms.setCombatantElevation(encounterId, combatant.actorId, { revision, z: clamped })
  ), { successMessage: `${combatant.name} 的高度已调整为 ${clamped >= 0 ? `+${clamped}` : clamped} 米。` });
}

async function addSetupCharacter(actor) {
  localError.value = '';
  if (!setup.value || !isOwner.value) return;
  const encounterId = setup.value.id;
  await mutateRoom('选择参战角色', ({ revision }) => (
    api.rooms.addCombatant(encounterId, { revision, actorId: actor.id, team: setupCharTeam.value })
  ), { successMessage: `${actor.name} 已加入初始化草稿，请拖到地图上。` });
}

async function addSetupMonster() {
  localError.value = '';
  if (!setup.value || !isOwner.value) return;
  if (!monsterAdd.templateId) {
    localError.value = '请选择怪物预设。';
    return;
  }
  const payload = { templateId: monsterAdd.templateId, team: monsterAdd.team };
  if (monsterAdd.name.trim()) payload.name = monsterAdd.name.trim();
  const encounterId = setup.value.id;
  const response = await mutateRoom('加入怪物', ({ revision }) => (
    api.rooms.addMonsterToEncounter(encounterId, { revision, ...payload })
  ), { successMessage: '怪物已加入初始化草稿，请拖到地图上。' });
  if (response) monsterAdd.name = '';
}

async function removeSetupCombatant(combatant) {
  localError.value = '';
  if (!setup.value || !isOwner.value) return;
  const encounterId = setup.value.id;
  await mutateRoom('移除参战单位', ({ revision }) => (
    api.rooms.removeCombatant(encounterId, combatant.actorId, revision)
  ), { successMessage: `已从初始化草稿移除 ${combatant.name}。` });
}

async function cancelSetup() {
  localError.value = '';
  if (!setup.value || !isOwner.value) return;
  if (typeof window !== 'undefined' && !window.confirm('确定取消当前战斗初始化草稿吗？')) return;
  const encounterId = setup.value.id;
  const response = await mutateRoom('取消初始化', ({ revision }) => (
    api.rooms.cancelEncounter(encounterId, revision)
  ), { successMessage: '已取消初始化草稿，房间仍处于探索模式。' });
  if (response) {
    draggingActorId.value = '';
    dragOverCell.value = null;
  }
}

async function toggleMoveMode() {
  localError.value = '';
  if (!active.value || !currentCombatant.value) return;
  if (!canAct.value) {
    localError.value = '只有当前行动者的控制者或房主可以移动它。';
    return;
  }
  if (!moveMode.value && !available.value.move) {
    localError.value = '本回合已没有可用的移动动作。';
    return;
  }
  moveMode.value = !moveMode.value;
}

async function submitMove(combatant, x, y) {
  localError.value = '';
  if (!active.value || !combatant) return;
  if (!canAct.value) {
    localError.value = '只有当前行动者的控制者或房主可以移动它。';
    return;
  }
  if (!moveMode.value) return;
  if (!available.value.move) {
    localError.value = '本回合已没有可用的移动动作。';
    return;
  }
  if (combatant.x === x && combatant.y === y) {
    localError.value = '请把图标拖到不同的格子。';
    return;
  }
  const scale = activeGridScale.value;
  const fp = resolveCombatantFootprint(combatant, scale);
  if (!isFootprintInsideMap({ x, y }, fp, activeMap.value)) {
    localError.value = `${combatant.name} 的占位形状超出地图边界，请往内侧拖动。`;
    return;
  }
  const distanceSubCells = Math.max(Math.abs(combatant.x - x), Math.abs(combatant.y - y));
  const maxMoveSubCells = toInteger(combatant.movementCells, 0) * scale;
  if (distanceSubCells > maxMoveSubCells) {
    localError.value = `目标距离 ${formatDistanceLabel(distanceSubCells / scale, scale)}，超过移动力 ${formatDistanceLabel(combatant.movementCells, scale)}，请重新拖动。`;
    return;
  }
  const encounterId = active.value.id;
  const actorId = combatant.actorId;
  const response = await mutateRoom('移动', ({ revision }) => (
    api.rooms.moveCombatant(encounterId, actorId, { revision, x, y })
  ), { successMessage: `${combatant.name} 已移动到目标格。` });
  if (response) {
    moveMode.value = false;
    const from = response.result && response.result.convertedFrom;
    conversionNote.value = from
      ? `本次移动由「${TURN_ACTION_LABELS[from] || from}」动作转化。` : '';
  }
}

async function submitBlock(mode) {
  localError.value = '';
  if (!active.value || !currentCombatant.value) return;
  if (!canAct.value) {
    localError.value = '只有当前行动者的控制者或房主可以格挡。';
    return;
  }
  if (!available.value.move) {
    localError.value = '本回合已没有可用的移动动作来格挡。';
    return;
  }
  const encounterId = active.value.id;
  const actorId = currentCombatant.value.actorId;
  const response = await mutateRoom('格挡', ({ revision }) => (
    api.rooms.blockCombatant(encounterId, actorId, { revision, mode })
  ), { successMessage: mode === 'brawl' ? '肉搏格挡成功。' : '白刃格挡成功。' });
  if (response) {
    moveMode.value = false;
    const from = response.result && response.result.convertedFrom;
    conversionNote.value = from
      ? `本次格挡由「${TURN_ACTION_LABELS[from] || from}」动作转化。` : '';
  }
}

async function submitAttack() {
  localError.value = '';
  if (!active.value || !currentCombatant.value) return;
  if (!canAct.value) {
    localError.value = '只有当前行动者的控制者或房主可以发起攻击。';
    return;
  }
  if (!attackForm.attackKey || !selectedAttack.value) {
    localError.value = '当前单位没有可用的攻击配置。';
    return;
  }
  if (!canUseSelectedAttack.value) {
    const costLabel = ACTION_COST_LABELS[selectedAttackCost.value] || selectedAttackCost.value;
    localError.value = `本回合已没有可用的${costLabel}来执行该攻击。`;
    return;
  }
  if (selectedAttackTargetMode.value === 'cell') {
    if (!attackForm.targetCell) {
      localError.value = '请在战斗地图上点击目标格子（范围效果中心落点）。';
      return;
    }
    const parsed = parseAttackKey(attackForm.attackKey);
    const encounterId = active.value.id;
    const actorId = currentCombatant.value.actorId;
    const response = await mutateRoom('范围效果（AoE）结算', ({ revision }) => (
      api.rooms.attack(encounterId, {
        revision,
        actorId,
        targetX: attackForm.targetCell.x,
        targetY: attackForm.targetCell.y,
        attackKind: parsed.attackKind,
        attackId: parsed.attackId,
      })
    ), { successMessage: '范围效果（AoE）已结算，完整结果见右侧「结算记录」。' });
    if (response) {
      moveMode.value = false;
      const from = response.result && response.result.convertedFrom;
      conversionNote.value = from
        ? `本次攻击由「${TURN_ACTION_LABELS[from] || from}」动作转化。` : '';
    }
    return;
  }
  if (!attackForm.targetActorId) {
    localError.value = '请选择攻击目标（可点击地图上的单位或从下拉框选择）。';
    return;
  }
  const parsed = parseAttackKey(attackForm.attackKey);
  const encounterId = active.value.id;
  const actorId = currentCombatant.value.actorId;
  const response = await mutateRoom('自动攻击结算', ({ revision }) => (
    api.rooms.attack(encounterId, {
      revision,
      actorId,
      targetActorId: attackForm.targetActorId,
      attackKind: parsed.attackKind,
      attackId: parsed.attackId,
    })
  ), { successMessage: '自动攻击已结算，完整结果见右侧「结算记录」。' });
  if (response) {
    moveMode.value = false;
    const from = response.result && response.result.convertedFrom;
    conversionNote.value = from
      ? `本次攻击由「${TURN_ACTION_LABELS[from] || from}」动作转化。` : '';
  }
}

async function handleNextTurn() {
  localError.value = '';
  if (!active.value) return;
  if (!canAct.value) {
    localError.value = '只有当前行动者的控制者或房主可以结束这个回合。';
    return;
  }
  const encounterId = active.value.id;
  const response = await mutateRoom('结束回合', ({ revision }) => (
    api.rooms.nextTurn(encounterId, { revision })
  ), { successMessage: '已结束当前回合，推进到下一行动者 / 下一轮。' });
  if (response) {
    moveMode.value = false;
    conversionNote.value = '';
  }
}

async function endEncounter() {
  localError.value = '';
  if (!isOwner.value || !active.value) return;
  const outcome = endOutcome.value;
  if (typeof window !== 'undefined' && !window.confirm(`确定以「${OUTCOME_LABELS[outcome] || outcome}」结束当前遭遇吗？结束后返回探索模式${outcome === 'victory' ? '，并自动生成待处理奖励账目' : ''}。`)) return;
  const encounterId = active.value.id;
  const response = await mutateRoom('结束遭遇', ({ revision }) => (
    api.rooms.endEncounter(encounterId, { revision, outcome })
  ), { successMessage: outcome === 'victory' ? '遭遇胜利结束，已生成待处理奖励。' : '遭遇已结束，房间回到探索模式。' });
  if (response) {
    moveMode.value = false;
    startSummary.value = '';
    activeTool.value = '';
  }
}

async function saveEncounterEdit() {
  localError.value = '';
  if (!isOwner.value || !active.value) return;
  if (!encounterEdit.name.trim()) {
    localError.value = '遭遇名称不能为空。';
    return;
  }
  const encounterId = active.value.id;
  const response = await mutateRoom('修改进行中遭遇', ({ revision }) => (
    api.rooms.updateEncounter(encounterId, {
      revision,
      name: encounterEdit.name.trim(),
      reward: cloneReward(encounterEdit.reward),
    })
  ), { successMessage: '遭遇名称 / 奖励配置已更新。' });
  if (response) {
    encounterEdit.name = active.value?.name || encounterEdit.name;
  }
}
</script>

<template>
  <div v-if="current" class="adv-tab-pane">
    <p v-if="localError" class="adv-alert adv-alert-error">{{ localError }}</p>

    <!-- 没有进行中的战斗，也没有初始化草稿 -->
    <section v-if="!active && !setup" class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>{{ isOwner ? '创建战斗初始化' : '当前没有进行中的遭遇' }}</h2>
          <p class="adv-hint">
            {{ isOwner
              ? '先创建初始化草稿：选择战斗地图与遭遇名称后，选择参战角色和怪物、在地图上拖动布置，全部放置后点击「开始战斗」。创建后房间仍处于探索模式。'
              : '只有房主可以创建和初始化战斗。房主开始战斗后，快照会同步（也支持自动轮询刷新）到这里。' }}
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
        <form v-else class="adv-form" @submit.prevent="submitCreateEncounter">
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
              {{ roomState.busy ? '创建中…' : '创建战斗（进入初始化）' }}
            </button>
            <span class="adv-hint">创建草稿不开始战斗，也不会自动加入任何角色；请在下方的初始化界面选择参战单位。</span>
          </div>
        </form>
      </template>
    </section>

    <!-- 房主初始化草稿：仅房主提交的快照中会出现 setupEncounter -->
    <template v-if="setup && !active">
      <section class="adv-panel adv-encounter-panel adv-setup-panel">
        <div class="adv-panel-head">
          <div>
            <span class="adv-eyebrow">战斗初始化草稿 · 仅房主可见</span>
            <h2>{{ setup.name }}</h2>
            <p class="adv-hint">
              仍处于探索模式 ·
              战斗地图：{{ setupMap ? `${setupMap.name}（${setupMap.widthCells} × ${setupMap.heightCells} 格）` : '—' }}
              · 参战单位 {{ setupCombatants.length }} 个
              <template v-if="setupUnplaced.length"> · <b class="adv-text-warn">{{ setupUnplaced.length }} 个尚未放置</b></template>
            </p>
          </div>
          <span class="adv-badge adv-badge-warn">初始化中</span>
        </div>

        <div class="adv-toolbar-row">
          <button
            type="button"
            class="adv-btn primary"
            :disabled="roomState.busy || !setupAllPlaced"
            @click="submitStartCombat"
          >{{ roomState.busy ? '处理中…' : '开始战斗' }}</button>
          <button type="button" class="adv-btn danger-ghost small" :disabled="roomState.busy" @click="cancelSetup">
            取消初始化
          </button>
          <span v-if="!setupCombatants.length" class="adv-hint">请先从下方选择参战角色或加入怪物。</span>
          <span v-else-if="!setupAllPlaced" class="adv-text-warn">
            还有 {{ setupUnplaced.length }} 个单位未放置：把它们拖到地图上后才能开始战斗。
          </span>
          <span v-else class="adv-hint">所有单位都已放置。点击「开始战斗」将一次完成先攻掷骰与动作资源初始化。</span>
        </div>

        <div class="adv-battle-map-area">
          <div class="adv-map-toolbar">
            <span>初始化布置：拖动地图上的图标，或下方「待放置」里的单位到地图上。松手后立即保存坐标，可反复拖动覆盖。</span>
          </div>

          <div v-if="setupUnplaced.length" class="adv-unplaced-tray">
            <span class="adv-hint">待放置（拖到地图上）：</span>
            <div
              v-for="unit in setupUnplaced"
              :key="unit.id"
              role="button"
              tabindex="0"
              class="adv-unplaced-chip"
              :class="{ selected: selectedSetupActorId === unit.actorId }"
              draggable="true"
              @dragstart="onTokenDragStart(unit, $event)"
              @dragend="onTokenDragEnd"
              @click="toggleSetupPick(unit)"
            >{{ unit.icon || '●' }} {{ unit.name }}</div>
          </div>

          <div v-if="setupMap" class="adv-map-canvas-shell">
            <div
              ref="canvasRef"
              class="adv-map-canvas"
              :class="{ 'dragging-over': !!dragOverCell, 'placing-mode': !!selectedSetupActorId }"
              :style="setupCanvasStyle"
              @click="onSetupMapClick"
              @dragenter.prevent="onMapDragOver"
              @dragover.prevent="onMapDragOver"
              @drop.prevent="onMapDrop"
            >
              <img
                v-if="mapImages.urls[setupMap.id]"
                class="adv-battle-bg"
                :src="mapImages.urls[setupMap.id]"
                :alt="setupMap.name || '初始化战斗地图'"
                draggable="false"
              />
              <div v-else class="adv-map-placeholder large">
                {{ mapImages.loading[setupMap.id] ? '正在加载战斗地图图片…' : (mapImages.errors[setupMap.id] || '战斗地图图片不可用') }}
              </div>
              <div class="adv-map-gridlines"></div>

              <!-- 地图格子海拔只读标注层 -->
              <div
                v-for="ec in setupElevationCells"
                :key="ec.key"
                class="adv-map-elev-cell"
                :style="ec.style"
              >
                <span>{{ ec.val > 0 ? `+${ec.val}` : ec.val }}</span>
              </div>

              <!-- 多格 / 不规则单位占位色块层 -->
              <template v-for="token in setupTokens" :key="`fp-${token.id}`">
                <div
                  v-for="cell in token.occupiedCells"
                  :key="cell.key"
                  class="adv-unit-cell"
                  :class="{
                    enemy: token.team === 'enemy',
                    neutral: token.team === 'neutral',
                    dead: token.dead,
                  }"
                  :style="{
                    ...cell.style,
                    '--token-color': token.color || (token.team === 'enemy' ? '#e5574f' : '#6f8dff'),
                  }"
                  draggable="true"
                  @dragstart="onTokenDragStart(token, $event)"
                  @dragend="onTokenDragEnd"
                  @click.stop
                ></div>
              </template>

              <div
                v-for="token in setupTokens"
                :key="token.id"
                role="button"
                tabindex="0"
                class="adv-token"
                :class="{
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
                :title="`${token.name}（${TEAM_LABELS[token.team] || token.team} · H${token.z >= 0 ? '+' : ''}${token.z}m · ${footprintSummary(token.footprint)}）· 拖动调整初始位置`"
                draggable="true"
                @dragstart="onTokenDragStart(token, $event)"
                @dragend="onTokenDragEnd"
                @click.stop
              >
                <span class="adv-token-icon">{{ token.icon || token.name.slice(0, 1) }}</span>
                <span class="adv-token-name">{{ token.name }}</span>
                <span v-if="token.z !== 0" class="adv-token-height">H{{ token.z > 0 ? `+${token.z}` : token.z }}</span>
                <span v-if="token.stackCount > 1" class="adv-token-stack">{{ token.stackCount }}</span>
              </div>

              <div
                v-for="preview in setupDragPreview.cells"
                :key="`dp-${preview.key}`"
                class="adv-drop-cell"
                :class="{ invalid: setupDragPreview.invalid }"
                :style="preview.style"
              ></div>
            </div>
          </div>
        </div>
      </section>

      <section class="adv-panel">
        <div class="adv-panel-head">
          <div>
            <h2>选择参战角色 <small>{{ availableSetupCharacters.length }} 个可加入</small></h2>
            <p class="adv-hint">从 actors 中选择 kind = character 的角色：普通玩家角色与房主的 NPC 角色都可以参战。加入后初始未放置，请拖到地图上。</p>
          </div>
        </div>
        <div class="adv-inline-form adv-setup-team-row">
          <label class="adv-inline-field">
            <span>加入时的队伍</span>
            <select v-model="setupCharTeam" class="adv-input small-input">
              <option value="party">party · 友方</option>
              <option value="enemy">enemy · 敌方</option>
              <option value="neutral">neutral · 中立</option>
            </select>
          </label>
        </div>
        <div v-if="!availableSetupCharacters.length" class="adv-state-box adv-empty">
          没有可加入的角色动态对象。可以到「角色动态」加入角色卡，或使用下方怪物预设。
        </div>
        <div v-else class="adv-combatant-list">
          <article v-for="actor in availableSetupCharacters" :key="actor.id" class="adv-combatant-row">
            <div class="adv-combatant-main">
              <span class="adv-avatar sm" :style="{ background: actor.color || undefined }">
                {{ actor.icon || actor.name.slice(0, 1) }}
              </span>
              <div>
                <b>{{ actor.name }}</b>
                <div class="adv-hint">{{ actor.isNpc ? 'NPC 角色' : '玩家角色' }} · 控制者用户 {{ actor.controllerUserId }}</div>
              </div>
            </div>
            <button type="button" class="adv-btn primary small" :disabled="roomState.busy" @click="addSetupCharacter(actor)">
              加入战斗
            </button>
          </article>
        </div>
      </section>

      <section class="adv-panel">
        <div class="adv-panel-head">
          <div>
            <h2>从怪物预设加入 <small>{{ monsterPresets.length }} 个预设</small></h2>
            <p class="adv-hint">怪物只能在初始化阶段加入；开始战斗后该入口不可用。加入后初始未放置，请拖到地图上。</p>
          </div>
        </div>
        <div v-if="!monsterPresets.length" class="adv-state-box adv-empty">
          <strong>房间还没有怪物预设</strong>
          <span>前往「怪物预设」创建后，再回来加入遭遇。</span>
        </div>
        <form v-else class="adv-form" @submit.prevent="addSetupMonster">
          <div class="adv-form-grid four">
            <label class="adv-field">
              <span>怪物预设 *</span>
              <select v-model="monsterAdd.templateId" class="adv-input">
                <option value="">— 请选择 —</option>
                <option v-for="monster in monsterPresets" :key="monster.id" :value="monster.id">
                  {{ monster.icon || '👹' }} {{ monster.name }}（HP {{ monster.maxHp }} / 防 {{ monster.armor }}）
                </option>
              </select>
            </label>
            <label class="adv-field">
              <span>队伍</span>
              <select v-model="monsterAdd.team" class="adv-input">
                <option value="enemy">enemy · 敌方</option>
                <option value="party">party · 友方</option>
                <option value="neutral">neutral · 中立</option>
              </select>
            </label>
            <label class="adv-field">
              <span>名称（可选）</span>
              <input v-model="monsterAdd.name" class="adv-input" type="text" placeholder="默认同预设名" />
            </label>
            <div class="adv-field adv-field-end">
              <button type="submit" class="adv-btn primary" :disabled="roomState.busy">加入怪物</button>
            </div>
          </div>
        </form>
      </section>

      <section class="adv-panel">
        <div class="adv-panel-head">
          <div>
            <h2>初始化参战单位 <small>{{ setupCombatants.length }} 个</small></h2>
            <p class="adv-hint">未放置的单位会高亮。把它们拖到地图上；开始战斗要求至少一个单位且全部已放置。</p>
          </div>
        </div>
        <div v-if="!setupCombatants.length" class="adv-state-box adv-empty">
          <strong>草稿里还没有参战单位</strong>
          <span>请从上方选择角色或加入怪物。</span>
        </div>
        <div v-else class="adv-combatant-list">
          <article
            v-for="combatant in setupCombatants"
            :key="combatant.id"
            class="adv-combatant-row"
            :class="{ 'adv-combatant-unplaced': !isCombatantPlaced(combatant) }"
          >
            <div class="adv-combatant-main">
              <span class="adv-avatar sm" :style="{ background: combatant.color || undefined }">
                {{ combatant.icon || combatant.name.slice(0, 1) }}
              </span>
              <div>
                <b>{{ combatant.name }}</b>
                <div class="adv-hint">
                  {{ combatantKindLabel(combatant) }} ·
                  {{ TEAM_LABELS[combatant.team] || combatant.team }} ·
                  体型 {{ footprintSummary(combatant.footprint) }} ·
                  高度 {{ combatant.z >= 0 ? `+${combatant.z}` : combatant.z }}m
                  <span v-if="isCombatantPlaced(combatant)" class="adv-badge adv-badge-ok">已放置</span>
                  <span v-else class="adv-badge adv-badge-warn">未放置 — 拖到地图上</span>
                </div>
              </div>
            </div>
            <div class="adv-actions">
              <div class="adv-height-control">
                <button type="button" class="adv-btn ghost small" :disabled="roomState.busy" @click="adjustCombatantElevation(combatant, (combatant.z || 0) - 1)">-1m</button>
                <span>H{{ (combatant.z || 0) > 0 ? `+${combatant.z}` : (combatant.z || 0) }}</span>
                <button type="button" class="adv-btn ghost small" :disabled="roomState.busy" @click="adjustCombatantElevation(combatant, (combatant.z || 0) + 1)">+1m</button>
              </div>
              <button type="button" class="adv-btn ghost small" :disabled="roomState.busy" @click="removeSetupCombatant(combatant)">
                移除
              </button>
            </div>
          </article>
        </div>
      </section>
    </template>

    <!-- 正式战斗 -->
    <template v-if="active">
      <section class="adv-panel adv-encounter-panel">
        <div class="adv-panel-head">
          <div>
            <span class="adv-eyebrow">当前进行中的遭遇</span>
            <h2>{{ active.name }}</h2>
            <p class="adv-hint">
              第 {{ active.round }} 轮 ·
              当前行动者：{{ currentCombatant ? currentCombatant.name : '—' }} ·
              战斗地图：{{ activeMap ? `${activeMap.name}（${activeMap.widthCells} × ${activeMap.heightCells} 格）` : '—' }}
            </p>
          </div>
          <span class="adv-badge adv-badge-danger">战斗模式</span>
        </div>

        <p v-if="startSummary" class="adv-alert adv-alert-info">{{ startSummary }}</p>

        <div class="adv-toolbar-row">
          <template v-if="isOwner">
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
          <span class="adv-hint">结束回合由当前行动者的控制者或房主操作（见下方行动栏）；地图工具栏所有成员都可以使用。</span>
        </div>

        <details v-if="isOwner" class="adv-details">
          <summary>修改进行中遭遇名称 / 奖励配置</summary>
          <form class="adv-form" @submit.prevent="saveEncounterEdit">
            <label class="adv-field">
              <span>遭遇名称</span>
              <input v-model="encounterEdit.name" class="adv-input" type="text" :disabled="!isOwner" />
            </label>
            <RewardFields v-model="encounterEdit.reward" label="遭遇奖励配置" :disabled="!isOwner" />
            <button type="submit" class="adv-btn ghost small" :disabled="roomState.busy">保存遭遇修改</button>
          </form>
        </details>

        <div class="adv-battle-map-area">
          <div class="adv-map-toolbar">
            <span v-if="moveMode" class="adv-badge adv-badge-accent">
              移动模式：拖动当前行动者的图标到目标格，松手后提交移动。
            </span>
            <span v-else>选择下方「移动」后才能拖动当前行动者的图标；也可使用左侧工具栏进行测距、共享掷骰与地图标记。</span>
          </div>

          <div class="adv-battle-layout">
            <nav class="adv-toolrail" aria-label="通用战斗工具">
              <span class="adv-eyebrow">工具</span>
              <button type="button" class="adv-tool-btn" :class="{ active: activeTool === 'measure' }" @click="toggleTool('measure')">测距</button>
              <button type="button" class="adv-tool-btn" :class="{ active: activeTool === 'roll' }" @click="toggleTool('roll')">共享掷骰</button>
              <button type="button" class="adv-tool-btn" :class="{ active: activeTool === 'marker' }" @click="toggleTool('marker')">地图标记</button>
              <span class="adv-hint">房主与成员同权</span>
            </nav>

            <div class="adv-battle-map-col">
              <div class="adv-map-canvas-shell">
                <div
                  v-if="activeMap"
                  ref="canvasRef"
                  class="adv-map-canvas"
                  :class="{ 'dragging-over': !!dragOverCell }"
                  :style="activeCanvasStyle"
                  @click="onActiveMapClick"
                  @dragenter.prevent="onMapDragOver"
                  @dragover.prevent="onMapDragOver"
                  @drop.prevent="onMapDrop"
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

                  <!-- 地图格子海拔只读标注层 -->
                  <div
                    v-for="ec in activeElevationCells"
                    :key="ec.key"
                    class="adv-map-elev-cell"
                    :style="ec.style"
                  >
                    <span>{{ ec.val > 0 ? `+${ec.val}` : ec.val }}</span>
                  </div>

                  <!-- 多格 / 不规则单位占位色块层（点击任意一格即可选中该单位） -->
                  <template v-for="token in activeTokens" :key="`fp-${token.id}`">
                    <div
                      v-for="cell in token.occupiedCells"
                      :key="cell.key"
                      class="adv-unit-cell"
                      :class="{
                        current: token.id === active.currentCombatantId || token.isCurrent,
                        targeted: attackForm.targetActorId === token.actorId,
                        enemy: token.team === 'enemy',
                        neutral: token.team === 'neutral',
                        dead: token.dead,
                      }"
                      :style="{
                        ...cell.style,
                        '--token-color': token.color || (token.team === 'enemy' ? '#e5574f' : '#6f8dff'),
                      }"
                      :draggable="isDraggable(token)"
                      @dragstart="onTokenDragStart(token, $event)"
                      @dragend="onTokenDragEnd"
                      @click.stop="selectAttackTargetOnMap(token)"
                    ></div>
                  </template>

                  <template v-for="point in measurePoints" :key="point.key">
                    <div class="adv-measure-cell" :style="cellBoxStyle(activeMap, point)">
                      <span>{{ point.label }}</span>
                    </div>
                  </template>

                  <div
                    v-if="attackForm.targetCell"
                    class="adv-target-cell"
                    :style="cellBoxStyle(activeMap, attackForm.targetCell)"
                  ><span>目标</span></div>

                  <button
                    v-for="marker in markers"
                    :key="marker.id"
                    type="button"
                    class="adv-map-marker"
                    :style="{
                      ...pointCenterStyle(marker.x, marker.y, activeMap),
                      '--marker-color': marker.color || '#ffd166',
                    }"
                    :title="`${marker.label || '标记'} · ${userName(marker.userId)} · 点击删除`"
                    @click.stop="removeMarker(marker)"
                  >{{ marker.label || '●' }}</button>

                  <div
                    v-for="token in activeTokens"
                    :key="token.id"
                    role="button"
                    tabindex="0"
                    class="adv-token"
                    :class="{
                      current: token.id === active.currentCombatantId || token.isCurrent,
                      targeted: attackForm.targetActorId === token.actorId,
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
                    :title="`${token.name}（${TEAM_LABELS[token.team] || token.team} · H${token.z >= 0 ? '+' : ''}${token.z}m · ${footprintSummary(token.footprint)}）${token.dead ? ' · 死亡' : ''}${token.unconscious ? ' · 昏厥' : ''} · 点击选为攻击目标`"
                    :draggable="isDraggable(token)"
                    @dragstart="onTokenDragStart(token, $event)"
                    @dragend="onTokenDragEnd"
                    @click.stop="selectAttackTargetOnMap(token)"
                  >
                    <span class="adv-token-icon">{{ token.icon || token.name.slice(0, 1) }}</span>
                    <span class="adv-token-name">{{ token.name }}</span>
                    <span v-if="token.z !== 0" class="adv-token-height">H{{ token.z > 0 ? `+${token.z}` : token.z }}</span>
                    <span v-if="token.stackCount > 1" class="adv-token-stack">{{ token.stackCount }}</span>
                  </div>

                  <div
                    v-for="preview in activeDragPreview.cells"
                    :key="`adp-${preview.key}`"
                    class="adv-drop-cell"
                    :class="{ invalid: activeDragPreview.invalid }"
                    :style="preview.style"
                  ></div>
                </div>
                <div v-else class="adv-state-box adv-empty">当前遭遇没有可用的战斗地图。</div>
              </div>
            </div>
          </div>
        </div>

        <div v-if="activeTool === 'measure'" class="adv-tool-panel">
          <div class="adv-panel-head">
            <div>
              <h2>测距（Chebyshev）</h2>
              <p class="adv-hint">在地图上依次点击起点格与终点格，查看两格之间的格数。测距不修改任何状态，所有成员都可使用。</p>
            </div>
            <button type="button" class="adv-btn ghost small" @click="resetMeasure">重新选择</button>
          </div>
          <p v-if="!measure.from" class="adv-hint">还没有选择起点：请点击地图上的起点格。</p>
          <p v-else-if="!measure.to" class="adv-hint">起点已选：请点击地图上的终点格。</p>
          <p v-if="measure.pending" class="adv-hint">正在测距…</p>
          <p v-if="measure.result" class="adv-alert adv-alert-info">
            测距结果：<b>{{ measure.result.distanceCells }} 格</b>（{{ measure.result.metric === 'chebyshev' ? 'Chebyshev' : measure.result.metric }}）
          </p>
        </div>

        <div v-if="activeTool === 'roll'" class="adv-tool-panel">
          <div class="adv-panel-head">
            <div>
              <h2>共享掷骰</h2>
              <p class="adv-hint">
                支持「常规求和」与「骰池 .ww」两种模式。每条结果统一为 { id, result }，写入 activeEncounter.diceRolls，所有成员可见。
              </p>
            </div>
          </div>
          <div class="adv-segmented" role="tablist" aria-label="掷骰模式">
            <button
              type="button"
              class="adv-seg-btn"
              :class="{ active: rollForm.mode === 'sum' }"
              @click="rollForm.mode = 'sum'"
            >常规求和</button>
            <button
              type="button"
              class="adv-seg-btn"
              :class="{ active: rollForm.mode === 'ww' }"
              @click="rollForm.mode = 'ww'"
            >骰池 .ww</button>
          </div>
          <form class="adv-form" @submit.prevent="submitRoll">
            <div class="adv-form-grid three">
              <label class="adv-field">
                <span>标签（可选）</span>
                <input v-model="rollForm.label" class="adv-input" type="text" maxlength="60" placeholder="例如：攻击检定" />
              </label>
              <label class="adv-field">
                <span>{{ rollForm.mode === 'ww' ? '骰数（1–100）' : '骰子数量（1–100）' }}</span>
                <input v-model.number="rollForm.count" class="adv-input" type="number" min="1" max="100" step="1" />
              </label>
              <label v-if="rollForm.mode === 'ww'" class="adv-field">
                <span>加骰阈值（5–10，默认 10）</span>
                <input v-model.number="rollForm.explodeOn" class="adv-input" type="number" min="5" max="10" step="1" />
              </label>
              <template v-else>
                <label class="adv-field">
                  <span>面数（2–1000）</span>
                  <input v-model.number="rollForm.sides" class="adv-input" type="number" min="2" max="1000" step="1" />
                </label>
                <label class="adv-field">
                  <span>调整值（-1000–1000）</span>
                  <input v-model.number="rollForm.modifier" class="adv-input" type="number" min="-1000" max="1000" step="1" />
                </label>
              </template>
            </div>
            <p v-if="rollForm.mode === 'ww'" class="adv-hint">
              骰池 .ww：每颗 d10 出 8/9/10 记 1 个成功；出目 ≥ 加骰阈值时追加一颗 d10 并继续加骰。没有合计值。
            </p>
            <div class="adv-actions">
              <button type="submit" class="adv-btn primary small" :disabled="roomState.busy">
                {{ rollForm.mode === 'ww' ? '掷骰池 .ww' : '掷骰（常规求和）' }}
              </button>
            </div>
          </form>

          <div v-if="lastRollResult" class="adv-roll-latest">
            <b>{{ diceRollTitle(lastRollResult) }}：</b>
            <span class="adv-badge">{{ diceRollModeLabel(lastRollResult.mode) }}</span>
            <span class="adv-hint">{{ diceRollInputSummary(lastRollResult) }}</span>
            <b v-if="lastRollResult.mode === 'ww'">成功数 {{ lastRollResult.successes }} · 加骰 {{ lastRollResult.explosions }}</b>
            <b v-else>合计 {{ lastRollResult.total }}</b>
          </div>

          <div class="adv-roll-history">
            <div class="adv-activity-title">共享骰子记录（{{ diceRolls.length }} 条）</div>
            <div v-if="!diceRolls.length" class="adv-hint">还没有掷骰记录。</div>
            <div v-for="roll in diceRollsNewest" :key="roll.id" class="adv-roll-row">
              <template v-if="roll.result">
                <div class="adv-roll-meta">
                  <b>{{ diceRollTitle(roll.result) }}</b>
                  <span class="adv-badge">{{ diceRollModeLabel(roll.result.mode) }}</span>
                  <span class="adv-hint">{{ diceRollInputSummary(roll.result) }}</span>
                </div>
                <div class="adv-roll-faces">
                  <b v-if="roll.result.mode === 'ww'">成功数 {{ roll.result.successes }} · 加骰 {{ roll.result.explosions }}</b>
                  <b v-else>合计 {{ roll.result.total }}</b>
                </div>
                <div v-if="roll.result.mode === 'ww'" class="adv-hint">
                  骰数 {{ roll.result.count }} · 加骰阈值 {{ roll.result.explodeOn }} · 实际投掷 {{ Array.isArray(roll.result.rolls) ? roll.result.rolls.length : roll.result.count }} 颗
                </div>
              </template>
            </div>
          </div>
        </div>

        <div v-if="activeTool === 'marker'" class="adv-tool-panel">
          <div class="adv-panel-head">
            <div>
              <h2>地图标记</h2>
              <p class="adv-hint">设置标签与颜色后，点击地图格添加标记；任何成员都可添加或删除。地图上的标记点击一次即可删除。</p>
            </div>
          </div>
          <div class="adv-form-grid two">
            <label class="adv-field">
              <span>标记标签（可选）</span>
              <input v-model="markerForm.label" class="adv-input" type="text" maxlength="40" placeholder="例如：危险区域" />
            </label>
            <label class="adv-field">
              <span>标记颜色</span>
              <input v-model="markerForm.color" class="adv-input" type="color" />
            </label>
          </div>
          <p v-if="!markers.length" class="adv-hint">当前没有地图标记。</p>
          <div v-else class="adv-marker-list">
            <span v-for="marker in markers" :key="marker.id" class="adv-marker-chip">
              <i class="adv-marker-dot" :style="{ background: marker.color || '#ffd166' }"></i>
              {{ marker.label || '标记' }}
              <button type="button" class="adv-chip-remove" aria-label="删除此地图标记" @click="removeMarker(marker)">×</button>
            </span>
          </div>
        </div>
      </section>

      <section class="adv-panel adv-action-bar">
        <div class="adv-panel-head">
          <div>
            <span class="adv-eyebrow">当前行动者 · 第 {{ active.round }} 轮</span>
            <h2>
              {{ currentCombatant ? currentCombatant.name : '—' }}
              <small v-if="currentCombatant">{{ TEAM_LABELS[currentCombatant.team] || currentCombatant.team }}</small>
            </h2>
            <p class="adv-hint">
              先攻 {{ currentCombatant ? currentCombatant.initiative : '—' }} ·
              防御：基础护甲 {{ currentActor ? currentActor.armor : '—' }} +
              格挡 {{ currentCombatant ? currentCombatant.blockArmor : 0 }} =
              有效 {{ toInteger(currentActor && currentActor.armor, 0) + toInteger(currentCombatant && currentCombatant.blockArmor, 0) }}
              · 移动力 {{ currentCombatant ? currentCombatant.movementCells : '—' }}{{ activeGridScale === 2 ? ' 米（细格×2）' : '' }}
              <template v-if="currentCombatant">
                · 高度 <b>{{ (currentCombatant.z || 0) >= 0 ? `+${currentCombatant.z || 0}` : currentCombatant.z }}m</b>
              </template>
            </p>
          </div>
          <div class="adv-actions">
            <div v-if="currentCombatant && canAct" class="adv-height-control" title="手动调整当前行动者高度（不消耗动作）">
              <span class="adv-hint">高度</span>
              <button type="button" class="adv-btn ghost small" :disabled="roomState.busy" @click="adjustCombatantElevation(currentCombatant, (currentCombatant.z || 0) - 1)">-1m</button>
              <b>{{ (currentCombatant.z || 0) > 0 ? `+${currentCombatant.z}` : (currentCombatant.z || 0) }}m</b>
              <button type="button" class="adv-btn ghost small" :disabled="roomState.busy" @click="adjustCombatantElevation(currentCombatant, (currentCombatant.z || 0) + 1)">+1m</button>
              <button v-if="(currentCombatant.z || 0) !== 0" type="button" class="adv-btn ghost small" :disabled="roomState.busy" @click="adjustCombatantElevation(currentCombatant, 0)">归零</button>
            </div>
            <span class="adv-badge adv-badge-accent">当前行动者</span>
          </div>
        </div>

        <div class="adv-action-grid">
          <div
            v-for="key in ACTION_KEYS"
            :key="key"
            class="adv-action-slot"
            :class="{ available: available[key], empty: !actions[key] }"
          >
            <span class="adv-action-label">{{ TURN_ACTION_LABELS[key] }}</span>
            <b class="adv-action-count">{{ actions[key] ?? 0 }}</b>
            <small>
              {{ available[key] ? '可使用' : '不可用' }}
              <template v-if="actionConversionHint(actions, key)"> · {{ actionConversionHint(actions, key) }}</template>
            </small>
          </div>
        </div>

        <p v-if="!currentCombatant" class="adv-alert adv-alert-info">当前没有行动者。</p>
        <p v-else-if="!canAct" class="adv-alert adv-alert-info">
          等待 {{ currentCombatant.name }} 的行动：只有当前行动者的控制者或房主可以操作。
          你仍可使用地图工具栏（测距、共享掷骰、地图标记）。
        </p>
        <p v-if="conversionNote" class="adv-alert adv-alert-info">{{ conversionNote }}</p>

        <fieldset class="adv-action-commands" :disabled="!canAct">
          <div class="adv-action-block">
            <h3>
              攻击
              <small>先选攻击方式，再在地图上点击单位（或未来的范围地点）选中目标</small>
            </h3>
            <form class="adv-form" @submit.prevent="submitAttack">
              <div v-if="!currentAttacks.length" class="adv-state-box adv-empty">
                该单位没有可用的攻击配置。
              </div>
              <div v-else class="adv-attack-cards-grid" role="radiogroup" aria-label="选择攻击方式">
                <button
                  v-for="attack in currentAttacks"
                  :key="attackKey(attack)"
                  type="button"
                  class="adv-attack-card"
                  :class="{
                    selected: attackKey(attack) === attackForm.attackKey,
                    unavailable: !isActionCostAvailable(available, attack.actionCost || 'standard'),
                  }"
                  :aria-pressed="attackKey(attack) === attackForm.attackKey"
                  :disabled="!canAct"
                  @click="selectAttackCard(attack)"
                >
                  <div class="adv-attack-card-head">
                    <b>{{ attack.name || attack.id }}</b>
                    <span class="adv-badge">{{ ACTION_COST_LABELS[attack.actionCost || 'standard'] || attack.actionCost }}</span>
                  </div>
                  <div class="adv-attack-card-stats">
                    <span>DP <b>{{ attack.dp }}</b></span>
                    <span>附加 <b>+{{ attack.extraSuccess }}</b></span>
                    <span>上限 <b>{{ attack.damageCap ?? '不截断' }}</b></span>
                  </div>
                  <div class="adv-attack-card-tags">
                    <span class="adv-hint">射程 {{ attack.rangeCells }} 格 · {{ attack.damageType || 'physical' }}/{{ attack.severity }}</span>
                    <span class="adv-badge">{{ attackTargetModeLabel(attack) }}</span>
                  </div>
                  <p v-if="attack.note" class="adv-hint adv-attack-card-note">{{ attack.note }}</p>
                  <div v-if="attack.features && attack.features.length" class="adv-attack-card-features">
                    <span
                      v-for="feature in attack.features"
                      :key="feature.id || feature.name"
                      class="adv-badge adv-badge-warn"
                    >特性：{{ feature.name || feature.id }}</span>
                  </div>
                </button>
              </div>

              <div class="adv-attack-selection-panel">
                <div class="adv-attack-target-bar">
                  <div class="adv-attack-target-info">
                    <span class="adv-eyebrow">已选目标</span>
                    <template v-if="selectedAttackTargetMode === 'cell'">
                      <b v-if="attackForm.targetCell">
                        范围中心（{{ attackForm.targetCell.x }}, {{ attackForm.targetCell.y }}）
                      </b>
                      <span v-else class="adv-hint">请在战斗地图上点击任意格子作为范围落点（可为空地）</span>
                      <span v-if="selectedAttackAoeRadius >= 1" class="adv-badge adv-badge-warn">
                        AoE 半径 {{ selectedAttackAoeRadius }} 格
                      </span>
                      <span v-if="attackForm.targetCell && selectedAttackAoeRadius >= 1" class="adv-badge">
                        范围内受影响 {{ aoePreviewTargets.length }} 人{{ aoePreviewTargets.length ? `：${aoePreviewTargets.map((t) => t.name).join('、')}` : '' }}
                      </span>
                    </template>
                    <template v-else>
                      <template v-if="selectedTargetCombatant">
                        <b>{{ selectedTargetCombatant.icon || '●' }} {{ selectedTargetCombatant.name }}</b>
                        <span class="adv-badge">{{ TEAM_LABELS[selectedTargetCombatant.team] || selectedTargetCombatant.team }}</span>
                      </template>
                      <span v-else class="adv-hint">尚未选中目标：请点击地图上的单位</span>
                    </template>
                    <span v-if="selectedTargetDistance !== null && selectedAttack" class="adv-badge" :class="selectedTargetDistance <= selectedAttack.rangeCells ? 'adv-badge-ok' : 'adv-badge-danger'">
                      距离 {{ formatDistanceLabel(selectedTargetDistance, activeGridScale) }} / 射程 {{ formatDistanceLabel(selectedAttack.rangeCells, activeGridScale) }}
                    </span>
                  </div>
                  <div v-if="selectedAttackTargetMode === 'unit'" class="adv-attack-target-fallback">
                    <select
                      v-model="attackForm.targetActorId"
                      class="adv-input small-input"
                      aria-label="切换攻击目标"
                      :disabled="!canAct"
                    >
                      <option v-if="!attackTargets.length" value="">无可选目标</option>
                      <option v-for="target in attackTargets" :key="target.actorId" :value="target.actorId">
                        {{ target.name }} · {{ TEAM_LABELS[target.team] || target.team }}
                      </option>
                    </select>
                  </div>
                </div>

                <div class="adv-attack-options">
                  <div class="adv-attack-options-head">
                    <span class="adv-eyebrow">通用攻击选项</span>
                    <span class="adv-badge">扩展预留</span>
                    <span class="adv-hint">适用于全部攻击方式：意志力、额外能量池与留手等修正（后端接入后启用）</span>
                  </div>
                  <div class="adv-attack-options-grid">
                    <label class="adv-option-slot">
                      <input v-model="attackOptions.useWillpower" type="checkbox" disabled />
                      <span>
                        <b>消耗意志力</b>
                        <small>
                          1 点换 +3DP 完美加值
                          <template v-if="currentActorWillpower">（当前 {{ currentActorWillpower.current }}/{{ currentActorWillpower.max }}）</template>
                        </small>
                      </span>
                    </label>
                    <label class="adv-option-slot">
                      <span>
                        <b>额外消耗能量池</b>
                        <small v-if="currentActorPools.length">
                          可用池：{{ currentActorPools.map((p) => `${p.name} ${p.current}/${p.max}`).join('、') }}
                        </small>
                        <small v-else>当前角色暂无能量池 · 预留扩展位</small>
                      </span>
                    </label>
                    <label class="adv-option-slot">
                      <input v-model="attackOptions.pullPunch" type="checkbox" disabled />
                      <span>
                        <b>留手 / 通用修正</b>
                        <small>宣言本次攻击伤害降一级或附加其他通用修正 · 预留扩展位</small>
                      </span>
                    </label>
                  </div>
                </div>
              </div>

              <div class="adv-actions">
                <button
                  type="submit"
                  class="adv-btn primary small"
                  :disabled="roomState.busy || !canAct || !canUseSelectedAttack || !attackForm.attackKey || (selectedAttackTargetMode === 'unit' ? !attackForm.targetActorId : !attackForm.targetCell)"
                >
                  {{ roomState.busy ? '结算中…' : `发起攻击${selectedAttack ? ` · ${selectedAttack.name || selectedAttack.id}` : ''}（${ACTION_COST_LABELS[selectedAttackCost] || selectedAttackCost}）` }}
                </button>
                <span v-if="attackConversionHint" class="adv-hint">{{ attackConversionHint }}</span>
                <span v-if="currentCombatant && !canUseSelectedAttack" class="adv-hint">
                  本回合已没有可用的{{ ACTION_COST_LABELS[selectedAttackCost] || selectedAttackCost }}。
                </span>
                <span class="adv-hint">自动攻击会校验目标阵营、射程与动作消耗并触发攻击特性；完整结果见右侧「结算记录」。</span>
              </div>
            </form>
          </div>

          <div class="adv-action-block">
            <h3>移动 <small>消耗 1 移动动作（可由标准转化）</small></h3>
            <div class="adv-actions">
              <button
                type="button"
                class="adv-btn small"
                :class="moveMode ? 'primary' : 'ghost'"
                :disabled="roomState.busy || !canAct || (!moveMode && !available.move)"
                @click="toggleMoveMode"
              >{{ moveMode ? '取消移动' : '移动' }}</button>
              <span v-if="moveConversionHint" class="adv-hint">{{ moveConversionHint }}（会消耗标准动作）</span>
              <span v-if="moveMode" class="adv-hint">现在拖动地图上当前行动者的图标，松手即提交移动。</span>
              <span v-if="currentCombatant && !available.move" class="adv-hint">本回合已没有可用的移动动作。</span>
            </div>
          </div>

          <div class="adv-action-block">
            <h3>格挡 <small>消耗 1 移动动作</small></h3>
            <div class="adv-actions">
              <button
                type="button"
                class="adv-btn ghost small"
                :disabled="roomState.busy || !canAct || !available.move"
                @click="submitBlock('brawl')"
              >肉搏格挡（技能 {{ blockLevel('brawl') }}）</button>
              <button
                type="button"
                class="adv-btn ghost small"
                :disabled="roomState.busy || !canAct || !available.move"
                @click="submitBlock('weaponry')"
              >白刃格挡（技能 {{ blockLevel('weaponry') }}）</button>
              <span class="adv-hint">成功获得等同于技能等级的格挡护甲，持续到自身下个回合开始；重复格挡取较高值。</span>
            </div>
          </div>

          <div class="adv-action-block">
            <h3>规则书其他战斗动作 <small>按规则书动作清单扩展 · 后端待接入</small></h3>
            <div class="adv-rule-actions-grid">
              <div v-for="ruleAction in RULEBOOK_COMBAT_ACTIONS" :key="ruleAction.id" class="adv-rule-action-card">
                <div class="adv-rule-action-head">
                  <b>{{ ruleAction.name }}</b>
                  <span class="adv-badge">{{ ruleAction.costLabel }}</span>
                </div>
                <p class="adv-hint">{{ ruleAction.summary }}</p>
                <button
                  type="button"
                  class="adv-btn ghost small"
                  disabled
                  :title="`${ruleAction.name}（${ruleAction.costLabel}）将在后端接口完成后启用`"
                >{{ ruleAction.name }}（待接入）</button>
              </div>
            </div>
          </div>

          <!-- 阶段生命周期效果队列（按注册顺序结算） -->
          <div
            v-if="currentCombatant && Array.isArray(currentCombatant.phaseEffects) && currentCombatant.phaseEffects.length"
            class="adv-panel"
            style="margin-top: 10px; padding: 10px;"
          >
            <div class="adv-panel-head" style="margin-bottom: 6px;">
              <div>
                <strong>阶段生命周期效果队列（{{ currentCombatant.phaseEffects.length }} 条）</strong>
                <span class="adv-hint" style="margin-left: 8px;">抵达对应时点时按从前往后顺序依次结算</span>
              </div>
            </div>
            <div class="adv-op-list">
              <div
                v-for="(entry, idx) in currentCombatant.phaseEffects"
                :key="entry.key || idx"
                class="adv-op-row"
              >
                <span class="adv-badge adv-badge-accent">{{ entry.phase }}</span>
                <b>{{ entry.featureName || entry.featureId }}</b>
                <span class="adv-badge">{{ entry.sourceType === 'buff' ? `状态 ${entry.sourceName || entry.buffId}` : `被动 ${entry.sourceName || ''}` }}</span>
                <span class="adv-hint">{{ (entry.ops || []).map((o) => o.op).join(', ') }}</span>
              </div>
            </div>
          </div>

          <div class="adv-actions adv-turn-end">
            <button type="button" class="adv-btn primary" :disabled="roomState.busy || !canAct" @click="handleNextTurn">
              结束回合
            </button>
            <span class="adv-hint">当前行动者的控制者或房主可以结束这个回合；结束后推进下一行动者 / 下一轮。</span>
          </div>
        </fieldset>
      </section>
    </template>
  </div>
</template>
