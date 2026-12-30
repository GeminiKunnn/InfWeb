<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { api } from '../js/backend-api.js';
import {
  backend,
  characterState,
  createQuickCharacter,
  loadCharacters,
  mutateRoom,
  roomState,
} from '../js/room-store.js';
import {
  ATTRIBUTE_OPTIONS,
  canSyncPlayerActor,
  findControlledPlayerActor,
  healthSummary,
  toInteger,
} from '../js/room-utils.js';

const current = computed(() => roomState.current);
const room = computed(() => current.value && current.value.room);
const actors = computed(() => (Array.isArray(current.value?.actors) ? current.value.actors : []));
const currentUserId = computed(() => (backend.user ? backend.user.id : null));
const isOwner = computed(() => !!(
  current.value && backend.user && room.value && room.value.ownerUserId === backend.user.id
));
const allowCharacterSync = computed(() => room.value?.settings?.allowCharacterSync === true);
const myPlayerActor = computed(() => findControlledPlayerActor(actors.value, currentUserId.value));
const canSyncCurrentPlayer = computed(() => canSyncPlayerActor(
  myPlayerActor.value, currentUserId.value, allowCharacterSync.value,
));

const localError = ref('');
const addForm = reactive({ characterId: '', icon: '🧙', color: '#6f8dff' });
const quickName = ref('');
const quickLoading = ref(false);

const editingActorId = ref('');
const actorEdit = reactive({ name: '', icon: '', color: '' });
const stateEditingId = ref('');
const stateForm = reactive({
  health: { intact: 0, b: 0, l: 0, a: 0, temp: 0 },
  willpower: 0,
  energyPools: [],
  attributeDamage: {},
});
const effectFormActorId = ref('');
const effectForm = reactive({ buffId: '', name: '', stacks: 1, maxStacks: '', note: '' });

onMounted(() => {
  loadCharacters();
});

const usedCharacterIds = computed(() => new Set(
  actors.value.filter((actor) => actor.kind === 'character').map((actor) => actor.characterId),
));
const availableCharacters = computed(() => characterState.list.filter((item) => (
  !usedCharacterIds.value.has(item.characterId)
)));

const stateHealthSum = computed(() => (
  toInteger(stateForm.health.intact, 0) + toInteger(stateForm.health.b, 0)
  + toInteger(stateForm.health.l, 0) + toInteger(stateForm.health.a, 0)
));

function canControl(actor) {
  return !!(
    actor && backend.user && (isOwner.value || actor.controllerUserId === backend.user.id)
  );
}

function controllerName(actor) {
  if (!current.value) return '—';
  const members = Array.isArray(current.value.members) ? current.value.members : [];
  const member = members.find((item) => item.userId === actor.controllerUserId);
  return member ? member.username : `用户 ${actor.controllerUserId}`;
}

function actorKindLabel(actor) {
  if (actor.kind !== 'character') return '怪物';
  return actor.isNpc ? 'NPC 角色' : '玩家角色';
}

function healthSegments(actor) {
  const health = (actor.state && actor.state.health) || {};
  const max = Math.max(1, actor.maxHealth || 1);
  return [
    { key: 'intact', label: '完好', value: toInteger(health.intact), color: 'var(--ok)' },
    { key: 'b', label: 'B', value: toInteger(health.b), color: 'var(--warning)' },
    { key: 'l', label: 'L', value: toInteger(health.l), color: '#e28b3c' },
    { key: 'a', label: 'A', value: toInteger(health.a), color: 'var(--danger)' },
    { key: 'temp', label: '临时', value: toInteger(health.temp), color: 'var(--accent)' },
  ].map((item) => ({ ...item, percent: Math.min(100, (item.value / max) * 100) }));
}

function energyPoolPercent(pool) {
  const max = Math.max(0, Number(pool?.max) || 0);
  const current = Math.max(0, Number(pool?.current) || 0);
  if (!max || !current) return 0;
  return Math.min(100, (current / max) * 100);
}

async function addCharacterActor() {
  localError.value = '';
  if (!isOwner.value && myPlayerActor.value) {
    localError.value = '你在本房间已控制一张玩家角色卡，请同步当前角色；每个成员在每个房间最多控制一张玩家角色卡。';
    return;
  }
  if (!addForm.characterId) {
    localError.value = '请选择要加入房间的角色卡。';
    return;
  }
  const payload = {
    characterId: addForm.characterId,
    icon: addForm.icon,
    color: addForm.color,
  };
  const response = await mutateRoom('加入角色', ({ revision, roomId }) => (
    api.rooms.addCharacterActor(roomId, { revision, ...payload })
  ), {
    successMessage: isOwner.value
      ? 'NPC 角色卡已加入房间，可继续选择其他角色卡加入。'
      : '玩家角色卡已加入房间。',
  });
  if (response) addForm.characterId = '';
}

async function syncCharacter() {
  localError.value = '';
  const actor = myPlayerActor.value;
  if (!actor) return;
  if (!canSyncCurrentPlayer.value) {
    localError.value = allowCharacterSync.value
      ? '当前角色卡不满足同步条件，请确认它仍是关联角色卡的玩家角色。'
      : '房主尚未开启角色卡同步。';
    return;
  }
  const response = await mutateRoom('同步角色卡', ({ revision }) => (
    api.rooms.syncActor(actor.id, revision)
  ), { successMessage: '角色卡已同步到该房间动态对象。' });
  if (response && response.result) {
    const result = response.result;
    roomState.notice = `角色卡已同步（角色卡 revision ${result.characterRevision}），最大生命 ${result.maxHealthBefore} → ${result.maxHealthAfter}。当前伤害、Buff、属性伤害与自定义外观名称已保留。`;
  }
}

async function quickCreate() {
  localError.value = '';
  quickLoading.value = true;
  try {
    const created = await createQuickCharacter(quickName.value);
    if (created && created.characterId) {
      quickName.value = '';
      addForm.characterId = created.characterId;
    }
  } finally {
    quickLoading.value = false;
  }
}

function startActorEdit(actor) {
  editingActorId.value = actor.id;
  actorEdit.name = actor.name;
  actorEdit.icon = actor.icon || '';
  actorEdit.color = actor.color || '';
}

async function saveActorEdit(actor) {
  localError.value = '';
  if (!actorEdit.name.trim()) {
    localError.value = '对象名称不能为空。';
    return;
  }
  const response = await mutateRoom('编辑动态对象信息', ({ revision }) => (
    api.rooms.updateActor(actor.id, {
      revision,
      name: actorEdit.name.trim(),
      icon: actorEdit.icon,
      color: actorEdit.color,
    })
  ), { successMessage: '对象信息已更新。' });
  if (response) editingActorId.value = '';
}

async function removeActor(actor) {
  if (!window.confirm(`确定从房间删除动态对象「${actor.name}」吗？`)) return;
  localError.value = '';
  await mutateRoom('删除动态对象', ({ revision }) => (
    api.rooms.deleteActor(actor.id, revision)
  ), { successMessage: '动态对象已删除。' });
}

function startStateEdit(actor) {
  localError.value = '';
  const health = (actor.state && actor.state.health) || {};
  const pools = actor.state && Array.isArray(actor.state.energyPools) ? actor.state.energyPools : [];
  const attrDamage = (actor.state && actor.state.attributeDamage) || {};
  stateForm.health = {
    intact: toInteger(health.intact, 0),
    b: toInteger(health.b, 0),
    l: toInteger(health.l, 0),
    a: toInteger(health.a, 0),
    temp: toInteger(health.temp, 0),
  };
  stateForm.willpower = toInteger(actor.state && actor.state.willpower && actor.state.willpower.current, 0);
  stateForm.energyPools = pools.map((pool) => ({ ...pool }));
  stateForm.attributeDamage = Object.fromEntries(
    ATTRIBUTE_OPTIONS.map((attribute) => [attribute.id, toInteger(attrDamage[attribute.id], 0)]),
  );
  stateEditingId.value = actor.id;
}

function fillFullHealth(actor) {
  stateForm.health.intact = actor.maxHealth;
  stateForm.health.b = 0;
  stateForm.health.l = 0;
  stateForm.health.a = 0;
  stateForm.health.temp = 0;
}

async function saveState(actor) {
  localError.value = '';
  const health = {
    intact: toInteger(stateForm.health.intact, 0),
    b: toInteger(stateForm.health.b, 0),
    l: toInteger(stateForm.health.l, 0),
    a: toInteger(stateForm.health.a, 0),
    temp: toInteger(stateForm.health.temp, 0),
  };
  const occupied = health.intact + health.b + health.l + health.a;
  if (Object.values(health).some((value) => value < 0)) {
    localError.value = '生命槽与临时生命必须是非负整数。';
    return;
  }
  if (occupied !== actor.maxHealth) {
    localError.value = `生命槽总和必须等于最大生命 ${actor.maxHealth}（当前 ${occupied}）。完好 + B + L + A = 最大生命；临时生命独立计算。`;
    return;
  }
  let payload = { health };
  if (actor.kind === 'character') {
    const willpower = toInteger(stateForm.willpower, 0);
    if (willpower < 0 || willpower > actor.maxWillpower) {
      localError.value = `意志力必须在 0–${actor.maxWillpower} 之间。`;
      return;
    }
    const energyPools = [];
    for (const pool of stateForm.energyPools) {
      const currentValue = toInteger(pool.current, 0);
      if (currentValue < 0 || currentValue > pool.max) {
        localError.value = `能量池「${pool.name || pool.id}」当前值必须在 0–${pool.max} 之间。`;
        return;
      }
      energyPools.push({ id: pool.id, current: currentValue });
    }
    const attributeDamage = {};
    for (const attribute of ATTRIBUTE_OPTIONS) {
      const value = toInteger(stateForm.attributeDamage[attribute.id], 0);
      if (value < 0) {
        localError.value = '属性伤害必须是非负整数。';
        return;
      }
      attributeDamage[attribute.id] = value;
    }
    payload = { health, willpower, energyPools, attributeDamage };
  }
  const response = await mutateRoom('调整动态对象状态', ({ revision }) => (
    api.rooms.patchActorState(actor.id, { revision, ...payload })
  ), { successMessage: '对象状态已调整。' });
  if (response) stateEditingId.value = '';
}

function openEffectForm(actor) {
  effectFormActorId.value = actor.id;
  effectForm.buffId = '';
  effectForm.name = '';
  effectForm.stacks = 1;
  effectForm.maxStacks = '';
  effectForm.note = '';
  localError.value = '';
}

async function addEffect(actor) {
  localError.value = '';
  if (!effectForm.buffId.trim()) {
    localError.value = '请输入状态 buffId。';
    return;
  }
  const payload = {
    actorId: actor.id,
    buffId: effectForm.buffId.trim(),
    stacks: Math.max(1, toInteger(effectForm.stacks, 1)),
    note: effectForm.note,
  };
  if (effectForm.name.trim()) payload.name = effectForm.name.trim();
  if (effectForm.maxStacks !== '' && effectForm.maxStacks != null) {
    payload.maxStacks = Math.max(1, toInteger(effectForm.maxStacks, 1));
  }
  const response = await mutateRoom('添加状态', ({ revision, roomId }) => (
    api.rooms.addEffect(roomId, { revision, ...payload })
  ), { successMessage: '状态已添加/叠加。' });
  if (response) effectFormActorId.value = '';
}

async function removeEffect(actor, effect) {
  if (!window.confirm(`确定删除 ${actor.name} 的状态「${effect.name || effect.buffId}」吗？`)) return;
  localError.value = '';
  await mutateRoom('删除状态', ({ revision, roomId }) => (
    api.rooms.deleteEffect(roomId, effect.id, revision)
  ), { successMessage: '状态已删除。' });
}
</script>

<template>
  <div v-if="current" class="adv-tab-pane">
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>{{ isOwner ? '加入 NPC 角色卡' : (myPlayerActor ? '我的玩家角色' : '加入我的角色卡') }}</h2>
          <p v-if="isOwner" class="adv-hint">
            房主通过这里加入的角色卡一律是 NPC（由房主控制）；可连续加入多个不同角色卡，同一张角色卡不能重复加入本房间。加入后是独立的房间动态对象。
          </p>
          <p v-else-if="myPlayerActor" class="adv-hint">
            普通成员每个房间最多控制一张玩家角色卡；当前角色可以编辑名称、状态并与其他成员一同参战。角色卡更新后，可按房主设置同步到房间动态对象。
          </p>
          <p v-else class="adv-hint">
            选择一张自己的角色卡加入；普通成员每个房间最多控制一张玩家角色卡。角色卡更新后，可由房主开启角色卡同步再手动同步。
          </p>
        </div>
        <button type="button" class="adv-btn ghost small" :disabled="characterState.loading" @click="loadCharacters">
          {{ characterState.loading ? '读取角色卡中…' : '刷新我的角色卡' }}
        </button>
      </div>

      <p v-if="localError" class="adv-alert adv-alert-error">{{ localError }}</p>
      <p v-if="characterState.error" class="adv-alert adv-alert-error">{{ characterState.error }}</p>

      <div v-if="!isOwner && myPlayerActor" class="adv-subpanel adv-current-player">
          <div class="adv-subpanel-head">
            <b>当前玩家角色</b>
            <span class="adv-badge adv-badge-accent">玩家角色</span>
          </div>
          <div class="adv-current-player-head">
            <span class="adv-avatar" :style="{ background: myPlayerActor.color || undefined }">
              {{ myPlayerActor.icon || myPlayerActor.name.slice(0, 1) }}
            </span>
            <div>
              <h3>{{ myPlayerActor.name }}</h3>
              <p class="adv-hint">
                关联角色卡 <code>{{ myPlayerActor.characterId }}</code> · 由你控制 · 本房间仅可控制这一张玩家角色卡。删除当前角色后可选择另一张加入。
              </p>
            </div>
          </div>
          <div class="adv-actions">
            <button
              type="button"
              class="adv-btn primary"
              :disabled="!canSyncCurrentPlayer || roomState.busy"
              @click="syncCharacter"
            >同步角色卡</button>
            <span v-if="!allowCharacterSync" class="adv-hint adv-text-warn">房主尚未开启角色卡同步。开启后可将最新角色卡数值同步到当前角色。</span>
            <span v-else class="adv-hint">同步会刷新最大生命、意志力、护甲、先攻、移动、攻击与能量池上限，并保留当前伤害、Buff、属性伤害和自定义外观名称。</span>
          </div>
        </div>

        <template v-else>
          <div v-if="!characterState.loaded || characterState.loading" class="adv-state-box">正在读取后端角色卡列表…</div>
          <template v-else>
          <form class="adv-form" @submit.prevent="addCharacterActor">
            <div class="adv-form-grid three">
              <label class="adv-field">
                <span>{{ isOwner ? '选择要加入的 NPC 角色卡 *' : '选择我的角色卡 *' }}</span>
                <select v-model="addForm.characterId" class="adv-input">
                  <option value="">— 请选择 —</option>
                  <option v-for="item in availableCharacters" :key="item.characterId" :value="item.characterId">
                    {{ item.name || '未命名角色' }} · rev {{ item.revision }} · {{ item.characterId.slice(0, 8) }}
                  </option>
                </select>
              </label>
              <label class="adv-field">
                <span>头像 / 图标</span>
                <input v-model="addForm.icon" class="adv-input" type="text" placeholder="🧙" />
              </label>
              <label class="adv-field">
                <span>颜色</span>
                <div class="adv-color-field">
                  <input v-model="addForm.color" class="adv-input" type="text" placeholder="#6f8dff" />
                  <input v-model="addForm.color" type="color" aria-label="选择颜色" />
                </div>
              </label>
            </div>
            <div class="adv-actions">
              <button type="submit" class="adv-btn primary" :disabled="roomState.busy || !addForm.characterId">
                {{ roomState.busy ? '处理中…' : (isOwner ? '加入 NPC 角色卡' : '以该角色加入房间') }}
              </button>
              <span v-if="!availableCharacters.length && characterState.list.length" class="adv-hint">
                {{ isOwner ? '你的角色卡都已加入本房间；同一角色卡不能重复加入。' : '你的角色卡都已加入本房间，或需要先新建一张角色卡。' }}
              </span>
              <span v-else-if="!characterState.list.length" class="adv-hint">你还没有角色卡，可在下方快速创建。</span>
            </div>
          </form>

          <div class="adv-subpanel adv-quick-character">
            <div class="adv-subpanel-head">
              <b>没有角色卡？快速创建一张最小角色卡</b>
            </div>
            <div class="adv-inline-form">
              <input v-model="quickName" class="adv-input" type="text" placeholder="新角色名称，例如：白夜荧" aria-label="快速创建角色名称" />
              <button type="button" class="adv-btn ghost" :disabled="quickLoading" @click="quickCreate">
                {{ quickLoading ? '创建中…' : '快速创建并选中' }}
              </button>
              <span class="adv-hint">创建后会自动刷新角色卡列表并选中，可调整图标与颜色再加入房间。</span>
            </div>
          </div>
          </template>
        </template>
    </section>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>动态对象 <small>{{ actors.length }} 个</small></h2>
          <p class="adv-hint">展示生命 / 意志力 / 能量池 / 属性伤害、状态 effects 与攻击列表；只有房主或控制者可编辑。</p>
        </div>
      </div>

      <div v-if="!actors.length" class="adv-state-box adv-empty">
        <strong>房间里还没有动态对象</strong>
        <span>先将自己的角色卡加入房间；开始遭遇后还会自动加入怪物单位。</span>
      </div>

      <div v-else class="adv-actor-list">
        <article
          v-for="actor in actors"
          :key="actor.id"
          class="adv-actor-card"
          :style="{ borderLeftColor: actor.color || undefined }"
        >
          <div class="adv-actor-head">
            <span class="adv-avatar" :style="{ background: actor.color || undefined }">
              {{ actor.icon || actor.name.slice(0, 1) }}
            </span>
            <div class="adv-actor-title">
              <h3>{{ actor.name }}</h3>
              <p class="adv-hint">
                <span
                  class="adv-badge small"
                  :class="actor.kind === 'monster' ? 'adv-badge-danger' : (actor.isNpc ? 'adv-badge-warn' : 'adv-badge-accent')"
                >
                  {{ actorKindLabel(actor) }}
                </span>
                控制者：{{ controllerName(actor) }} ·
                防御 {{ actor.armor }} · 先攻 +{{ actor.initiativeBonus }} · 移动 {{ actor.movementCells }} 格
              </p>
            </div>
            <div class="adv-actor-flags">
              <span v-if="actor.dead" class="adv-badge adv-badge-danger">死亡</span>
              <span v-if="actor.unconscious" class="adv-badge adv-badge-warn">昏厥</span>
            </div>
          </div>

          <div class="adv-vitals">
            <div class="adv-vital-block wide">
              <div class="adv-vital-label"><span>生命状态</span><b>{{ actor.state?.health?.intact ?? 0 }} / {{ actor.maxHealth }} 完好 · 临时 {{ actor.state?.health?.temp ?? 0 }}</b></div>
              <div class="adv-health-bar">
                <template v-for="segment in healthSegments(actor)" :key="segment.key">
                  <span
                    v-if="segment.value > 0"
                    class="adv-health-seg"
                    :style="{ width: `${segment.percent}%`, background: segment.color }"
                    :title="`${segment.label} ${segment.value}`"
                  ></span>
                </template>
              </div>
              <div class="adv-health-chips">
                <span v-for="segment in healthSegments(actor)" :key="segment.key" class="adv-health-chip">
                  {{ segment.label }} <b>{{ segment.value }}</b>
                </span>
              </div>
              <span class="adv-hint">{{ healthSummary(actor.state?.health) }}</span>
            </div>

            <div v-if="actor.kind === 'character'" class="adv-vital-block">
              <div class="adv-vital-label"><span>意志力</span><b>{{ actor.state?.willpower?.current ?? 0 }} / {{ actor.maxWillpower }}</b></div>
              <div class="adv-health-bar thin">
                <span
                  class="adv-health-seg"
                  :style="{ width: `${actor.maxWillpower ? Math.min(100, ((actor.state?.willpower?.current ?? 0) / actor.maxWillpower) * 100) : 0}%`, background: 'var(--accent)' }"
                ></span>
              </div>
            </div>

            <div v-if="actor.state?.energyPools?.length" class="adv-vital-block">
              <div class="adv-vital-label"><span>能量池</span></div>
              <div v-for="pool in actor.state.energyPools" :key="pool.id" class="adv-pool-item">
                <div class="adv-pool-row">
                  <span>{{ pool.name || pool.id }}</span>
                  <b>{{ pool.current }} / {{ pool.max }}</b>
                </div>
                <div
                  class="adv-health-bar thin"
                  role="progressbar"
                  :aria-label="pool.name || pool.id"
                  :aria-valuenow="pool.current ?? 0"
                  aria-valuemin="0"
                  :aria-valuemax="pool.max ?? 0"
                  :title="`${pool.name || pool.id}：${pool.current ?? 0} / ${pool.max ?? 0}`"
                >
                  <span
                    v-if="energyPoolPercent(pool) > 0"
                    class="adv-health-seg adv-pool-seg"
                    :style="{ width: `${energyPoolPercent(pool)}%` }"
                  ></span>
                </div>
              </div>
            </div>

            <div v-if="actor.state?.attributeDamage && Object.values(actor.state.attributeDamage).some((v) => v > 0)" class="adv-vital-block">
              <div class="adv-vital-label"><span>属性伤害</span></div>
              <div class="adv-health-chips">
                <span
                  v-for="attribute in ATTRIBUTE_OPTIONS"
                  v-show="(actor.state.attributeDamage[attribute.id] || 0) > 0"
                  :key="attribute.id"
                  class="adv-health-chip"
                >{{ attribute.name }} <b>{{ actor.state.attributeDamage[attribute.id] }}</b></span>
              </div>
            </div>
          </div>

          <div class="adv-effects">
            <div class="adv-subpanel-head">
              <b>状态 effects（{{ (actor.effects || []).length }}）</b>
              <button
                v-if="canControl(actor)"
                type="button"
                class="adv-btn ghost small"
                @click="effectFormActorId === actor.id ? (effectFormActorId = '') : openEffectForm(actor)"
              >{{ effectFormActorId === actor.id ? '收起' : '+ 直接添加状态' }}</button>
            </div>
            <div v-if="!(actor.effects || []).length" class="adv-hint">暂无状态。</div>
            <div v-else class="adv-effect-chips">
              <span v-for="effect in actor.effects" :key="effect.id" class="adv-effect-chip">
                <b>{{ effect.name || effect.buffId }}</b>
                <span v-if="effect.buffId" class="adv-hint">{{ effect.buffId }}</span>
                <span>×{{ effect.stacks }}<template v-if="effect.maxStacks"> / {{ effect.maxStacks }}</template></span>
                <small v-if="effect.note">{{ effect.note }}</small>
                <button
                  v-if="canControl(actor)"
                  type="button"
                  class="adv-chip-remove"
                  title="删除整条状态"
                  @click="removeEffect(actor, effect)"
                >×</button>
              </span>
            </div>
            <form
              v-if="effectFormActorId === actor.id"
              class="adv-form adv-effect-form"
              @submit.prevent="addEffect(actor)"
            >
              <div class="adv-form-grid four">
                <label class="adv-field">
                  <span>buffId *</span>
                  <input v-model="effectForm.buffId" class="adv-input" type="text" placeholder="burn" />
                </label>
                <label class="adv-field">
                  <span>名称 name</span>
                  <input v-model="effectForm.name" class="adv-input" type="text" placeholder="燃烧" />
                </label>
                <label class="adv-field">
                  <span>stacks / value</span>
                  <input v-model.number="effectForm.stacks" class="adv-input" type="number" min="1" step="1" />
                </label>
                <label class="adv-field">
                  <span>maxStacks（可选）</span>
                  <input v-model="effectForm.maxStacks" class="adv-input" type="number" min="1" step="1" placeholder="不设上限" />
                </label>
              </div>
              <label class="adv-field">
                <span>note</span>
                <input v-model="effectForm.note" class="adv-input" type="text" placeholder="状态说明（可选）" />
              </label>
              <div class="adv-actions">
                <button type="submit" class="adv-btn primary small" :disabled="roomState.busy">添加 / 叠加状态</button>
                <span class="adv-hint">同一 actor + buffId 会累加层数并按 maxStacks 封顶。</span>
              </div>
            </form>
          </div>

          <details class="adv-actor-attacks">
            <summary>攻击列表（{{ (actor.attacks || []).length }}）</summary>
            <div v-if="!(actor.attacks || []).length" class="adv-hint">该对象没有可用攻击配置。</div>
            <div v-else class="adv-attack-list">
              <div v-for="attack in actor.attacks" :key="`${attack.kind}-${attack.id}`" class="adv-attack-row">
                <b>{{ attack.name || attack.id }}</b>
                <span class="adv-hint">
                  kind {{ attack.kind }} · id {{ attack.id }} · dp {{ attack.dp }} · 上限 {{ attack.damageCap ?? '不截断' }} ·
                  附加 {{ attack.extraSuccess }} · 射程 {{ attack.rangeCells }} 格 · {{ attack.damageType }} · {{ attack.severity }}
                </span>
              </div>
            </div>
          </details>

          <div class="adv-actions wrap">
            <button
              v-if="canControl(actor)"
              type="button"
              class="adv-btn ghost small"
              @click="stateEditingId === actor.id ? (stateEditingId = '') : startStateEdit(actor)"
            >{{ stateEditingId === actor.id ? '收起状态编辑' : '编辑 / 调整状态' }}</button>
            <button
              v-if="canControl(actor)"
              type="button"
              class="adv-btn ghost small"
              @click="editingActorId === actor.id ? (editingActorId = '') : startActorEdit(actor)"
            >{{ editingActorId === actor.id ? '收起重命名' : '编辑名称 / 图标 / 颜色' }}</button>
            <button
              v-if="canControl(actor)"
              type="button"
              class="adv-btn danger-ghost small"
              :disabled="roomState.busy"
              @click="removeActor(actor)"
            >删除对象</button>
            <span class="adv-hint">对象 ID：<code>{{ actor.id }}</code></span>
          </div>

          <form
            v-if="editingActorId === actor.id"
            class="adv-form adv-inline-panel"
            @submit.prevent="saveActorEdit(actor)"
          >
            <div class="adv-form-grid three">
              <label class="adv-field">
                <span>名称 *</span>
                <input v-model="actorEdit.name" class="adv-input" type="text" />
              </label>
              <label class="adv-field">
                <span>图标</span>
                <input v-model="actorEdit.icon" class="adv-input" type="text" />
              </label>
              <label class="adv-field">
                <span>颜色</span>
                <div class="adv-color-field">
                  <input v-model="actorEdit.color" class="adv-input" type="text" />
                  <input v-model="actorEdit.color" type="color" aria-label="选择对象颜色" />
                </div>
              </label>
            </div>
            <div class="adv-actions">
              <button type="submit" class="adv-btn primary small" :disabled="roomState.busy">保存对象信息</button>
              <button type="button" class="adv-btn ghost small" @click="editingActorId = ''">取消</button>
            </div>
          </form>

          <form
            v-if="stateEditingId === actor.id"
            class="adv-form adv-inline-panel adv-state-editor"
            @submit.prevent="saveState(actor)"
          >
            <div class="adv-subpanel-head">
              <b>生命槽（intact + B + L + A 必须 = {{ actor.maxHealth }}）</b>
              <button type="button" class="adv-btn ghost small" @click="fillFullHealth(actor)">填入完全恢复</button>
            </div>
            <div class="adv-form-grid five">
              <label class="adv-field">
                <span>完好 intact</span>
                <input v-model.number="stateForm.health.intact" class="adv-input" type="number" min="0" step="1" />
              </label>
              <label class="adv-field">
                <span>B 轻伤</span>
                <input v-model.number="stateForm.health.b" class="adv-input" type="number" min="0" step="1" />
              </label>
              <label class="adv-field">
                <span>L 重伤</span>
                <input v-model.number="stateForm.health.l" class="adv-input" type="number" min="0" step="1" />
              </label>
              <label class="adv-field">
                <span>A 恶化</span>
                <input v-model.number="stateForm.health.a" class="adv-input" type="number" min="0" step="1" />
              </label>
              <label class="adv-field">
                <span>temp 临时生命</span>
                <input v-model.number="stateForm.health.temp" class="adv-input" type="number" min="0" step="1" />
              </label>
            </div>
            <p class="adv-hint" :class="{ 'adv-text-danger': stateHealthSum !== actor.maxHealth }">
              当前完好+B+L+A = {{ stateHealthSum }}；最大生命 {{ actor.maxHealth }}。
              <template v-if="stateHealthSum !== actor.maxHealth">（不一致会被后端拒绝，请调整后再保存）</template>
            </p>

            <template v-if="actor.kind === 'character'">
              <div class="adv-form-grid two">
                <label class="adv-field">
                  <span>意志力当前值（0–{{ actor.maxWillpower }}）</span>
                  <input v-model.number="stateForm.willpower" class="adv-input" type="number" min="0" :max="actor.maxWillpower" step="1" />
                </label>
              </div>
              <div v-if="stateForm.energyPools.length" class="adv-subpanel">
                <b>能量池当前值</b>
                <div class="adv-form-grid three">
                  <label v-for="pool in stateForm.energyPools" :key="pool.id" class="adv-field">
                    <span>{{ pool.name || pool.id }}（0–{{ pool.max }}）</span>
                    <input v-model.number="pool.current" class="adv-input" type="number" min="0" :max="pool.max" step="1" />
                  </label>
                </div>
              </div>
              <div class="adv-subpanel">
                <b>属性伤害（非负整数）</b>
                <div class="adv-form-grid three">
                  <label v-for="attribute in ATTRIBUTE_OPTIONS" :key="attribute.id" class="adv-field">
                    <span>{{ attribute.name }}（{{ attribute.id }}）</span>
                    <input v-model.number="stateForm.attributeDamage[attribute.id]" class="adv-input" type="number" min="0" step="1" />
                  </label>
                </div>
              </div>
            </template>

            <div class="adv-actions">
              <button type="submit" class="adv-btn primary small" :disabled="roomState.busy">保存状态调整</button>
              <button type="button" class="adv-btn ghost small" @click="stateEditingId = ''">取消</button>
            </div>
          </form>
        </article>
      </div>
    </section>
  </div>
</template>
