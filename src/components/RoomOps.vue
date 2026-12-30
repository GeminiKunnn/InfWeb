<script setup>
// 控制台页面（原能力 OP 页）：测试期管理员与普通玩家均可见并可用。
// 后端对应接口位于 /api/rooms/:roomId/admin/*，已标记为管理员接口，正式版由权限管控。
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { api } from '../js/backend-api.js';
import { mutateRoom, roomState } from '../js/room-store.js';
import {
  healthSummary,
  OP_OPTIONS,
  toInteger,
} from '../js/room-utils.js';

const current = computed(() => roomState.current);
const room = computed(() => current.value && current.value.room);
const actors = computed(() => (
  current.value && Array.isArray(current.value.actors) ? current.value.actors : []
));

const selectedActorId = ref('');
const selectedActor = computed(() => (
  actors.value.find((actor) => actor.id === selectedActorId.value) || null
));
const isCharacterActor = computed(() => !!(
  selectedActor.value && selectedActor.value.kind === 'character' && selectedActor.value.characterId
));

const localError = ref('');
const sheetLoading = ref(false);
const actorSheet = ref(null);
const itemCatalog = ref([]);
const buffCatalog = ref([]);

const stateForm = reactive({
  intact: 0,
  b: 0,
  l: 0,
  a: 0,
  temp: 0,
  willpower: 0,
  energyPools: [],
  persistToCharacter: false,
});

const progressForm = reactive({
  mode: 'delta',
  dStory: 0,
  cStory: 0,
  bStory: 0,
  aStory: 0,
  sStory: 0,
  score: 0,
  xp: 0,
});

const itemForm = reactive({
  itemId: '',
  qty: 1,
});

const opForm = reactive({
  op: 'addBuff',
  buffId: '',
  name: '',
  stacks: 1,
  maxStacks: '',
  note: '',
  b: 0,
  l: 0,
  a: 0,
  value: 1,
  amount: 1,
  severity: 'L',
});

function actorRoleLabel(actor) {
  if (!actor) return '';
  if (actor.kind === 'monster') return '怪物';
  return actor.isNpc ? 'NPC' : '玩家角色';
}

function actorOptionLabel(actor) {
  const hp = actor.state && actor.state.health ? healthSummary(actor.state.health) : '—';
  return `[${actorRoleLabel(actor)}] ${actor.name} · ${hp}`;
}

function syncStateFormFromActor(actor) {
  if (!actor || !actor.state) return;
  const h = actor.state.health || {};
  stateForm.intact = toInteger(h.intact, actor.maxHealth || 0);
  stateForm.b = toInteger(h.b, 0);
  stateForm.l = toInteger(h.l, 0);
  stateForm.a = toInteger(h.a, 0);
  stateForm.temp = toInteger(h.temp, 0);
  stateForm.willpower = toInteger(actor.state.willpower && actor.state.willpower.current, 0);
  stateForm.energyPools = (Array.isArray(actor.state.energyPools) ? actor.state.energyPools : []).map((pool) => ({
    id: pool.id,
    name: pool.name || pool.id,
    current: toInteger(pool.current, 0),
    max: toInteger(pool.max, 0),
  }));
}

async function loadSelectedSheet() {
  actorSheet.value = null;
  if (!room.value || !selectedActor.value || !isCharacterActor.value) return;
  sheetLoading.value = true;
  try {
    actorSheet.value = await api.rooms.admin.getActorSheet(room.value.id, selectedActor.value.id);
  } catch (e) {
    /* 读取失败时仅留空，由操作报错提示 */
  } finally {
    sheetLoading.value = false;
  }
}

async function loadCatalogs() {
  try {
    const [resData, buffData] = await Promise.all([
      api.resources.list().catch(() => null),
      api.resources.buffs().catch(() => null),
    ]);
    if (resData && Array.isArray(resData.resources)) {
      itemCatalog.value = resData.resources.filter((item) => item && item.type === 'item');
    }
    if (buffData && Array.isArray(buffData.buffs)) {
      buffCatalog.value = buffData.buffs;
    }
  } catch (e) {
    /* 忽略静态目录加载失败 */
  }
}

watch(actors, (list) => {
  if (!list.some((actor) => actor.id === selectedActorId.value)) {
    const preferred = list.find((actor) => actor.kind === 'character' && !actor.isNpc) || list[0];
    selectedActorId.value = preferred ? preferred.id : '';
  }
  syncStateFormFromActor(selectedActor.value);
}, { immediate: true, deep: true });

watch(selectedActorId, () => {
  syncStateFormFromActor(selectedActor.value);
  loadSelectedSheet();
}, { immediate: true });

onMounted(() => {
  loadCatalogs();
});

const healthTotal = computed(() => (
  toInteger(stateForm.intact, 0) + toInteger(stateForm.b, 0) + toInteger(stateForm.l, 0) + toInteger(stateForm.a, 0)
));

function autoBalanceIntact() {
  if (!selectedActor.value) return;
  const maxHp = toInteger(selectedActor.value.maxHealth, 0);
  const dmg = Math.max(0, toInteger(stateForm.b, 0))
    + Math.max(0, toInteger(stateForm.l, 0))
    + Math.max(0, toInteger(stateForm.a, 0));
  stateForm.intact = Math.max(0, maxHp - dmg);
}

async function submitActorState(restoreFull = false) {
  localError.value = '';
  if (!selectedActor.value) {
    localError.value = '请先选择一个目标单位。';
    return;
  }
  const actor = selectedActor.value;
  let body;
  if (restoreFull) {
    body = {
      actorId: actor.id,
      restoreFull: true,
      persistToCharacter: stateForm.persistToCharacter && isCharacterActor.value,
    };
  } else {
    const intact = toInteger(stateForm.intact, -1);
    const b = toInteger(stateForm.b, -1);
    const l = toInteger(stateForm.l, -1);
    const a = toInteger(stateForm.a, -1);
    const temp = toInteger(stateForm.temp, -1);
    if ([intact, b, l, a, temp].some((v) => v < 0)) {
      localError.value = '生命槽各项必须是非负整数。';
      return;
    }
    if (intact + b + l + a !== actor.maxHealth) {
      localError.value = `完好 + B + L + A 必须等于最大生命值 ${actor.maxHealth}（当前 ${intact + b + l + a}）。可点击「自动补齐完好」。`;
      return;
    }
    body = {
      actorId: actor.id,
      health: { intact, b, l, a, temp },
      willpower: Math.max(0, Math.min(actor.maxWillpower || 0, toInteger(stateForm.willpower, 0))),
      energyPools: stateForm.energyPools.map((pool) => ({
        id: pool.id,
        current: Math.max(0, Math.min(pool.max, toInteger(pool.current, 0))),
      })),
      persistToCharacter: stateForm.persistToCharacter && isCharacterActor.value,
    };
  }
  const res = await mutateRoom(
    restoreFull ? `控制台一键回满：${actor.name}` : `控制台修改血量/状态：${actor.name}`,
    ({ revision, roomId }) => api.rooms.admin.setActorState(roomId, { revision, ...body }),
    { successMessage: `${actor.name} 状态已更新。` },
  );
  if (res) await loadSelectedSheet();
}

async function submitProgress(override = null) {
  localError.value = '';
  if (!selectedActor.value || !isCharacterActor.value) {
    localError.value = '只有关联角色卡的角色/NPC 才能修改分数与支线点。';
    return;
  }
  const mode = override ? override.mode : progressForm.mode;
  const payload = { actorId: selectedActor.value.id, mode };
  const progressFields = ['dStory', 'cStory', 'bStory', 'aStory', 'sStory', 'score', 'xp'];
  for (const field of progressFields) {
    const raw = override ? override[field] : progressForm[field];
    if (raw === '' || raw === null || raw === undefined) continue;
    const val = toInteger(raw, NaN);
    if (!Number.isInteger(val)) {
      localError.value = `${field} 必须是整数。`;
      return;
    }
    if (mode === 'delta' && val === 0 && !override) continue;
    if (mode === 'set' && val < 0) {
      localError.value = '直接设定模式下数值不能小于 0。';
      return;
    }
    payload[field] = val;
  }
  if (progressFields.every((field) => payload[field] === undefined)) {
    localError.value = '请至少填写一项非零的支线点、分数或经验值变动。';
    return;
  }
  const res = await mutateRoom(
    `控制台调整进度：${selectedActor.value.name}`,
    ({ revision, roomId }) => api.rooms.admin.updateCharacterProgress(roomId, { revision, ...payload }),
    { successMessage: `${selectedActor.value.name} 的支线/分数/XP 已更新。` },
  );
  if (res) {
    if (!override) {
      progressForm.dStory = 0;
      progressForm.cStory = 0;
      progressForm.bStory = 0;
      progressForm.aStory = 0;
      progressForm.sStory = 0;
      progressForm.score = 0;
      progressForm.xp = 0;
    }
    await loadSelectedSheet();
  }
}

async function submitItemAction(action, explicitItemId = null, explicitQty = undefined) {
  localError.value = '';
  if (!selectedActor.value || !isCharacterActor.value) {
    localError.value = '只有关联角色卡的角色/NPC 才能操作背包物品。';
    return;
  }
  const itemId = String(explicitItemId !== null ? explicitItemId : itemForm.itemId).trim();
  if (!itemId) {
    localError.value = '请输入或选择物品 itemId。';
    return;
  }
  const payload = { actorId: selectedActor.value.id, action, itemId };
  if (explicitQty !== undefined) {
    if (explicitQty !== null) payload.qty = toInteger(explicitQty, 1);
  } else if (action === 'add' || action === 'set') {
    const qty = toInteger(itemForm.qty, -1);
    if ((action === 'add' && qty < 1) || (action === 'set' && qty < 0)) {
      localError.value = action === 'add' ? '给予数量必须是正整数。' : '设定数量必须是非负整数。';
      return;
    }
    payload.qty = qty;
  } else if (action === 'remove') {
    const qty = toInteger(itemForm.qty, 0);
    if (qty >= 1) payload.qty = qty;
  }

  const actionLabel = action === 'add' ? '给予物品' : action === 'set' ? '设定物品数量' : '删除/扣除物品';
  const res = await mutateRoom(
    `控制台${actionLabel}：${selectedActor.value.name} · ${itemId}`,
    ({ revision, roomId }) => api.rooms.admin.updateCharacterItems(roomId, { revision, ...payload }),
    { successMessage: `${selectedActor.value.name} 背包物品已更新。` },
  );
  if (res) await loadSelectedSheet();
}

function buildOpPayload() {
  if (!selectedActor.value) throw new Error('请先选择目标单位。');
  const payload = {
    op: opForm.op,
    targetActorId: selectedActor.value.id,
  };
  if (opForm.op === 'addBuff' || opForm.op === 'removeBuff') {
    const buffId = opForm.buffId.trim();
    if (!buffId) throw new Error('请输入或选择 buffId。');
    payload.buffId = buffId;
    if (opForm.op === 'addBuff') {
      const stacks = toInteger(opForm.stacks, 0);
      if (stacks < 1) throw new Error('addBuff.stacks 必须是正整数。');
      payload.stacks = stacks;
      if (opForm.name.trim()) payload.name = opForm.name.trim();
      if (opForm.maxStacks !== '' && opForm.maxStacks != null) {
        const maxStacks = toInteger(opForm.maxStacks, 0);
        if (maxStacks < 1 || stacks > maxStacks) throw new Error('maxStacks 必须是正整数且不小于 stacks。');
        payload.maxStacks = maxStacks;
      }
      payload.note = opForm.note || '';
    } else if (opForm.stacks !== '' && opForm.stacks != null) {
      const stacks = toInteger(opForm.stacks, 0);
      if (stacks < 1) throw new Error('removeBuff.stacks 留空表示移除整条；填写时必须是正整数。');
      payload.stacks = stacks;
    }
    return payload;
  }
  if (opForm.op === 'restoreHealth') {
    for (const key of ['b', 'l', 'a']) {
      const value = toInteger(opForm[key], -1);
      if (value < 0) throw new Error('restoreHealth 的 b / l / a 必须是非负整数。');
      payload[key] = value;
    }
    if (payload.b + payload.l + payload.a < 1) throw new Error('restoreHealth 至少需要 b、l、a 之一大于 0。');
    return payload;
  }
  if (opForm.op === 'grantTempHealth') {
    const value = toInteger(opForm.value, 0);
    if (value < 1) throw new Error('grantTempHealth.value 必须是正整数。');
    payload.value = value;
    return payload;
  }
  if (opForm.op === 'dealDamage') {
    const amount = toInteger(opForm.amount, 0);
    if (amount < 1) throw new Error('dealDamage.amount 必须是正整数。');
    payload.amount = amount;
    payload.severity = opForm.severity;
    return payload;
  }
  throw new Error('未知 op。');
}

async function submitAdminOp() {
  localError.value = '';
  let payload;
  try {
    payload = buildOpPayload();
  } catch (e) {
    localError.value = e.message;
    return;
  }
  const res = await mutateRoom(
    `控制台执行 OP：${payload.op} → ${selectedActor.value.name}`,
    ({ revision, roomId }) => api.rooms.admin.executeOp(roomId, { revision, ...payload }),
    { successMessage: `OP ${payload.op} 已执行，结果见右侧结算记录。` },
  );
  if (res) await loadSelectedSheet();
}
</script>

<template>
  <div v-if="current" class="adv-tab-pane">
    <p v-if="localError" class="adv-alert adv-alert-error">{{ localError }}</p>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>控制台</h2>
          <p class="adv-hint">
            测试期高权限控制台：房主与普通玩家均可见且可用，可直接修改任意单位血量/状态、增减玩家分数与支线、给予/删除物品以及执行运行期 OP。
            后端对应接口位于 <code>/api/rooms/:roomId/admin/*</code>，已标记为管理员接口，正式版将接入权限管控。
          </p>
        </div>
        <span class="adv-badge adv-badge-danger">管理员测试接口</span>
      </div>

      <div v-if="!actors.length" class="adv-state-box adv-empty">
        <strong>房间内暂无动态对象</strong>
        <span>请先在「角色动态」加入角色卡，或在战斗中添加怪物。</span>
      </div>

      <template v-else>
        <div class="adv-form-grid two">
          <label class="adv-field">
            <span>选择操作目标单位 *</span>
            <select v-model="selectedActorId" class="adv-input">
              <option v-for="actor in actors" :key="actor.id" :value="actor.id">
                {{ actorOptionLabel(actor) }}
              </option>
            </select>
          </label>
          <div v-if="selectedActor" class="adv-field adv-field-end">
            <span>当前状态概览</span>
            <div class="adv-hint">
              <b>{{ selectedActor.name }}</b>（{{ actorRoleLabel(selectedActor) }}）·
              最大生命 <b>{{ selectedActor.maxHealth }}</b> ·
              {{ healthSummary(selectedActor.state && selectedActor.state.health) }}
              <template v-if="selectedActor.maxWillpower">
                · 意志 {{ selectedActor.state?.willpower?.current ?? 0 }}/{{ selectedActor.maxWillpower }}
              </template>
            </div>
          </div>
        </div>
      </template>
    </section>

    <template v-if="selectedActor">
      <!-- 1. 血量与动态状态 -->
      <section class="adv-panel">
        <div class="adv-panel-head">
          <div>
            <h3>血量 / 意志 / 能量池修改</h3>
            <p class="adv-hint">
              当前槽位合计：<b>{{ healthTotal }}</b> / {{ selectedActor.maxHealth }}（完好 + B + L + A 需等于最大生命值）。
            </p>
          </div>
          <div class="adv-actions">
            <button type="button" class="adv-btn ghost small" @click="autoBalanceIntact">自动补齐完好</button>
            <button type="button" class="adv-btn primary small" :disabled="roomState.busy" @click="submitActorState(true)">
              一键回满
            </button>
          </div>
        </div>

        <div class="adv-form-grid five">
          <label class="adv-field">
            <span>完好 intact</span>
            <input v-model.number="stateForm.intact" class="adv-input" type="number" min="0" step="1" />
          </label>
          <label class="adv-field">
            <span>轻伤 B</span>
            <input v-model.number="stateForm.b" class="adv-input" type="number" min="0" step="1" />
          </label>
          <label class="adv-field">
            <span>重伤 L</span>
            <input v-model.number="stateForm.l" class="adv-input" type="number" min="0" step="1" />
          </label>
          <label class="adv-field">
            <span>恶性 A</span>
            <input v-model.number="stateForm.a" class="adv-input" type="number" min="0" step="1" />
          </label>
          <label class="adv-field">
            <span>临时生命 temp</span>
            <input v-model.number="stateForm.temp" class="adv-input" type="number" min="0" step="1" />
          </label>
        </div>

        <div v-if="selectedActor.maxWillpower > 0 || stateForm.energyPools.length" class="adv-form-grid three">
          <label v-if="selectedActor.maxWillpower > 0" class="adv-field">
            <span>意志力（上限 {{ selectedActor.maxWillpower }}）</span>
            <input
              v-model.number="stateForm.willpower"
              class="adv-input"
              type="number"
              min="0"
              :max="selectedActor.maxWillpower"
              step="1"
            />
          </label>
          <label v-for="pool in stateForm.energyPools" :key="pool.id" class="adv-field">
            <span>{{ pool.name }}（上限 {{ pool.max }}）</span>
            <input
              v-model.number="pool.current"
              class="adv-input"
              type="number"
              min="0"
              :max="pool.max"
              step="1"
            />
          </label>
        </div>

        <div class="adv-actions">
          <button type="button" class="adv-btn primary" :disabled="roomState.busy" @click="submitActorState(false)">
            应用血量 / 状态修改
          </button>
          <label v-if="isCharacterActor" class="adv-hint" style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
            <input v-model="stateForm.persistToCharacter" type="checkbox" />
            同时写回角色卡 hpSlots
          </label>
        </div>
      </section>

      <!-- 2. 玩家分数 / 支线 / XP 与 3. 物品背包 -->
      <section v-if="isCharacterActor" class="adv-panel">
        <div class="adv-panel-head">
          <div>
            <h3>角色卡进度（支线 / 分数 / XP）</h3>
            <p class="adv-hint">直接读写目标关联角色卡的 <code>data.progress</code>，立即持久化。</p>
          </div>
          <div class="adv-actions">
            <span v-if="sheetLoading" class="adv-hint">加载角色卡…</span>
            <template v-else-if="actorSheet && actorSheet.progress">
              <span class="adv-badge">S:{{ actorSheet.progress.sStory || 0 }}</span>
              <span class="adv-badge">A:{{ actorSheet.progress.aStory || 0 }}</span>
              <span class="adv-badge">B:{{ actorSheet.progress.bStory || 0 }}</span>
              <span class="adv-badge">C:{{ actorSheet.progress.cStory || 0 }}</span>
              <span class="adv-badge">D:{{ actorSheet.progress.dStory || 0 }}</span>
              <span class="adv-badge">分数：{{ actorSheet.progress.score }}</span>
              <span class="adv-badge">XP：{{ actorSheet.progress.xp }}</span>
            </template>
          </div>
        </div>

        <div class="adv-form-grid five">
          <label class="adv-field">
            <span>D 级支线 dStory</span>
            <input v-model.number="progressForm.dStory" class="adv-input" type="number" step="1" />
          </label>
          <label class="adv-field">
            <span>C 级支线 cStory</span>
            <input v-model.number="progressForm.cStory" class="adv-input" type="number" step="1" />
          </label>
          <label class="adv-field">
            <span>B 级支线 bStory</span>
            <input v-model.number="progressForm.bStory" class="adv-input" type="number" step="1" />
          </label>
          <label class="adv-field">
            <span>A 级支线 aStory</span>
            <input v-model.number="progressForm.aStory" class="adv-input" type="number" step="1" />
          </label>
          <label class="adv-field">
            <span>S 级支线 sStory</span>
            <input v-model.number="progressForm.sStory" class="adv-input" type="number" step="1" />
          </label>
        </div>
        <div class="adv-form-grid three">
          <label class="adv-field">
            <span>操作模式</span>
            <select v-model="progressForm.mode" class="adv-input">
              <option value="delta">增减（正数给予 / 负数扣除）</option>
              <option value="set">直接设为指定值</option>
            </select>
          </label>
          <label class="adv-field">
            <span>分数 score</span>
            <input v-model.number="progressForm.score" class="adv-input" type="number" step="1" />
          </label>
          <label class="adv-field">
            <span>经验 xp</span>
            <input v-model.number="progressForm.xp" class="adv-input" type="number" step="1" />
          </label>
        </div>

        <div class="adv-actions">
          <button type="button" class="adv-btn primary" :disabled="roomState.busy" @click="submitProgress()">
            {{ progressForm.mode === 'delta' ? '应用增减' : '直接设定' }}
          </button>
          <button type="button" class="adv-btn ghost small" :disabled="roomState.busy" @click="submitProgress({ mode: 'delta', dStory: 1 })">+1 支线</button>
          <button type="button" class="adv-btn ghost small" :disabled="roomState.busy" @click="submitProgress({ mode: 'delta', score: 1000 })">+1000 分数</button>
          <button type="button" class="adv-btn ghost small" :disabled="roomState.busy" @click="submitProgress({ mode: 'delta', score: -500 })">-500 分数</button>
          <button type="button" class="adv-btn ghost small" :disabled="roomState.busy" @click="submitProgress({ mode: 'delta', xp: 10 })">+10 XP</button>
        </div>
      </section>

      <section v-if="isCharacterActor" class="adv-panel">
        <div class="adv-panel-head">
          <div>
            <h3>角色卡背包物品给予 / 删除</h3>
            <p class="adv-hint">直接修改目标关联角色卡的 <code>data.inventory</code>，支持输入任意 itemId 或选择已有物品资源。</p>
          </div>
          <span class="adv-badge">当前物品 {{ actorSheet && actorSheet.inventory ? actorSheet.inventory.length : 0 }} 种</span>
        </div>

        <div v-if="actorSheet && actorSheet.inventory && actorSheet.inventory.length" class="adv-subpanel">
          <div class="adv-subpanel-head"><b>当前背包物品</b></div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <div
              v-for="entry in actorSheet.inventory"
              :key="entry.id"
              class="adv-badge"
              style="display:inline-flex;align-items:center;gap:8px;padding:6px 10px;"
            >
              <span><b>{{ entry.id }}</b> × {{ entry.qty }}</span>
              <button
                type="button"
                class="adv-btn ghost small"
                :disabled="roomState.busy"
                @click="submitItemAction('remove', entry.id, 1)"
              >
                -1
              </button>
              <button
                type="button"
                class="adv-btn danger small"
                :disabled="roomState.busy"
                @click="submitItemAction('remove', entry.id, null)"
              >
                删除
              </button>
            </div>
          </div>
        </div>
        <p v-else class="adv-hint">当前背包为空。</p>

        <div class="adv-form-grid two">
          <label class="adv-field">
            <span>物品 itemId *</span>
            <input
              v-model="itemForm.itemId"
              class="adv-input"
              type="text"
              list="console-item-catalog"
              placeholder="例如 origin-minor-healing-potion"
            />
            <datalist id="console-item-catalog">
              <option v-for="item in itemCatalog" :key="item.id" :value="item.id">
                {{ item.name }}（{{ item.itemKind || 'item' }}）
              </option>
            </datalist>
          </label>
          <label class="adv-field">
            <span>数量 qty</span>
            <input v-model.number="itemForm.qty" class="adv-input" type="number" min="1" step="1" />
          </label>
        </div>

        <div class="adv-actions">
          <button type="button" class="adv-btn primary" :disabled="roomState.busy" @click="submitItemAction('add')">
            给予物品
          </button>
          <button type="button" class="adv-btn ghost" :disabled="roomState.busy" @click="submitItemAction('remove')">
            扣除数量
          </button>
          <button type="button" class="adv-btn ghost" :disabled="roomState.busy" @click="submitItemAction('set')">
            设为指定数量
          </button>
        </div>
      </section>

      <!-- 4. 运行期 OP 快捷执行 -->
      <section class="adv-panel">
        <div class="adv-panel-head">
          <div>
            <h3>高权限运行期 OP 执行</h3>
            <p class="adv-hint">
              调用 <code>POST /api/rooms/:roomId/admin/ops</code>，不限探索/战斗阶段与网格距离，直接作用于上方所选目标 <b>{{ selectedActor.name }}</b>。
            </p>
          </div>
          <span class="adv-badge">目标：{{ selectedActor.name }}</span>
        </div>

        <div class="adv-form-grid two">
          <label class="adv-field">
            <span>op *</span>
            <select v-model="opForm.op" class="adv-input">
              <option v-for="option in OP_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
          </label>
          <div class="adv-field adv-field-end">
            <span>当前目标 Buff（{{ (selectedActor.effects || []).length }}）</span>
            <div class="adv-hint">
              <template v-if="(selectedActor.effects || []).length">
                {{ selectedActor.effects.map((e) => `${e.name || e.buffId}(${e.buffId})×${e.stacks}`).join('、') }}
              </template>
              <template v-else>无 Buff</template>
            </div>
          </div>
        </div>

        <div class="adv-subpanel">
          <div class="adv-subpanel-head"><b>op 参数</b></div>
          <template v-if="opForm.op === 'addBuff'">
            <div class="adv-form-grid four">
              <label class="adv-field">
                <span>buffId *</span>
                <input
                  v-model="opForm.buffId"
                  class="adv-input"
                  type="text"
                  list="console-buff-catalog"
                  placeholder="sampleBuff"
                />
                <datalist id="console-buff-catalog">
                  <option v-for="buff in buffCatalog" :key="buff.id" :value="buff.id">
                    {{ buff.name }}（{{ buff.persistence }}）
                  </option>
                </datalist>
              </label>
              <label class="adv-field">
                <span>name</span>
                <input v-model="opForm.name" class="adv-input" type="text" placeholder="默认同 buffId" />
              </label>
              <label class="adv-field">
                <span>stacks / value</span>
                <input v-model.number="opForm.stacks" class="adv-input" type="number" min="1" step="1" />
              </label>
              <label class="adv-field">
                <span>maxStacks（可选）</span>
                <input v-model="opForm.maxStacks" class="adv-input" type="number" min="1" step="1" placeholder="不设上限" />
              </label>
            </div>
            <label class="adv-field">
              <span>note</span>
              <input v-model="opForm.note" class="adv-input" type="text" placeholder="状态说明（可选）" />
            </label>
          </template>

          <template v-else-if="opForm.op === 'removeBuff'">
            <div class="adv-form-grid two">
              <label class="adv-field">
                <span>buffId *</span>
                <input
                  v-model="opForm.buffId"
                  class="adv-input"
                  type="text"
                  list="console-buff-catalog"
                  placeholder="sampleBuff"
                />
              </label>
              <label class="adv-field">
                <span>stacks（留空=移除整条）</span>
                <input v-model="opForm.stacks" class="adv-input" type="number" min="1" step="1" placeholder="留空移除整条" />
              </label>
            </div>
          </template>

          <template v-else-if="opForm.op === 'restoreHealth'">
            <div class="adv-form-grid three">
              <label class="adv-field">
                <span>b（轻伤恢复为完好）</span>
                <input v-model.number="opForm.b" class="adv-input" type="number" min="0" step="1" />
              </label>
              <label class="adv-field">
                <span>l（重伤恢复为完好）</span>
                <input v-model.number="opForm.l" class="adv-input" type="number" min="0" step="1" />
              </label>
              <label class="adv-field">
                <span>a（恶性恢复为完好）</span>
                <input v-model.number="opForm.a" class="adv-input" type="number" min="0" step="1" />
              </label>
            </div>
          </template>

          <template v-else-if="opForm.op === 'grantTempHealth'">
            <label class="adv-field">
              <span>value（正整数）</span>
              <input v-model.number="opForm.value" class="adv-input" type="number" min="1" step="1" />
            </label>
          </template>

          <template v-else-if="opForm.op === 'dealDamage'">
            <div class="adv-form-grid two">
              <label class="adv-field">
                <span>amount（正整数）</span>
                <input v-model.number="opForm.amount" class="adv-input" type="number" min="1" step="1" />
              </label>
              <label class="adv-field">
                <span>severity</span>
                <select v-model="opForm.severity" class="adv-input">
                  <option value="B">B · 轻伤</option>
                  <option value="L">L · 重伤</option>
                  <option value="A">A · 恶性</option>
                </select>
              </label>
            </div>
          </template>
        </div>

        <div class="adv-actions">
          <button type="button" class="adv-btn primary" :disabled="roomState.busy" @click="submitAdminOp">
            {{ roomState.busy ? '执行中…' : '执行控制台 OP' }}
          </button>
        </div>
      </section>
    </template>
  </div>
</template>
