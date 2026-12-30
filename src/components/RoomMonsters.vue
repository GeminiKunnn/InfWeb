<script setup>
import { computed, reactive, ref } from 'vue';
import { api } from '../js/backend-api.js';
import { backend, mutateRoom, roomState } from '../js/room-store.js';
import {
  buildMonsterPayload,
  FOOTPRINT_PRESETS,
  footprintSummary,
  normalizeFootprintCells,
} from '../js/room-utils.js';

const current = computed(() => roomState.current);
const room = computed(() => current.value && current.value.room);
const isOwner = computed(() => !!(
  current.value && backend.user && room.value && room.value.ownerUserId === backend.user.id
));
const monsters = computed(() => (
  isOwner.value && Array.isArray(current.value?.monsters) ? current.value.monsters : []
));

const FOOTPRINT_GRID_SIZE = 6;

function emptyAttack() {
  return {
    id: '',
    name: '',
    dp: 5,
    damageCap: null,
    extraSuccess: 0,
    rangeCells: 1,
    damageType: 'physical',
    severity: 'L',
  };
}

function emptyForm() {
  return {
    name: '',
    icon: '👹',
    color: '#6f8dff',
    maxHp: 10,
    armor: 0,
    initiativeBonus: 0,
    movementCells: 3,
    footprint: [],
    attacks: [],
    note: '',
  };
}

const form = reactive(emptyForm());
const visible = ref(false);
const editingId = ref('');
const localError = ref('');

const footprintKeySet = computed(() => new Set(
  (Array.isArray(form.footprint) ? form.footprint : []).map((c) => `${c.dx},${c.dy}`),
));

const footprintBoardCells = computed(() => {
  const cells = [];
  for (let dy = 0; dy < FOOTPRINT_GRID_SIZE; dy += 1) {
    for (let dx = 0; dx < FOOTPRINT_GRID_SIZE; dx += 1) {
      cells.push({ dx, dy, key: `${dx},${dy}`, active: footprintKeySet.value.has(`${dx},${dy}`) });
    }
  }
  return cells;
});

function applyFootprintPreset(preset) {
  form.footprint = preset.cells.map((c) => ({ ...c }));
}

function toggleFootprintCell(dx, dy) {
  const list = Array.isArray(form.footprint) ? form.footprint.map((c) => ({ ...c })) : [];
  const idx = list.findIndex((c) => c.dx === dx && c.dy === dy);
  if (idx >= 0) list.splice(idx, 1);
  else list.push({ dx, dy });
  form.footprint = list;
}

function normalizeFormFootprint() {
  form.footprint = normalizeFootprintCells(form.footprint);
}

function nextAttackId() {
  const used = new Set(form.attacks.map((attack) => attack.id));
  let index = form.attacks.length + 1;
  while (used.has(`attack-${index}`)) index += 1;
  return `attack-${index}`;
}

function addAttack() {
  form.attacks.push({ ...emptyAttack(), id: nextAttackId(), name: `攻击 ${form.attacks.length + 1}` });
}

function removeAttack(index) {
  form.attacks.splice(index, 1);
}

function resetForm() {
  Object.assign(form, emptyForm());
  editingId.value = '';
  localError.value = '';
}

function openCreate() {
  resetForm();
  visible.value = true;
}

function openEdit(monster) {
  resetForm();
  editingId.value = monster.id;
  Object.assign(form, {
    name: monster.name,
    icon: monster.icon || '',
    color: monster.color || '',
    maxHp: monster.maxHp,
    armor: monster.armor,
    initiativeBonus: monster.initiativeBonus,
    movementCells: monster.movementCells,
    footprint: Array.isArray(monster.footprint) ? monster.footprint.map((c) => ({ ...c })) : [],
    attacks: (monster.attacks || []).map((attack) => ({ ...attack })),
    note: monster.note || '',
  });
  visible.value = true;
}

async function submitMonster() {
  localError.value = '';
  if (!isOwner.value) return;
  if (!String(form.name || '').trim()) {
    localError.value = '请输入怪物预设名称。';
    return;
  }
  const payload = buildMonsterPayload(form);
  const label = editingId.value ? '编辑怪物预设' : '创建怪物预设';
  const response = await mutateRoom(label, ({ revision, roomId }) => (
    editingId.value
      ? api.rooms.updateMonster(editingId.value, { revision, ...payload })
      : api.rooms.createMonster(roomId, { revision, ...payload })
  ), { successMessage: editingId.value ? '怪物预设已更新。' : '怪物预设已创建。' });
  if (response) {
    resetForm();
    visible.value = false;
  }
}

async function removeMonster(monster) {
  if (!isOwner.value) return;
  if (!window.confirm(`确定删除怪物预设「${monster.name}」吗？`)) return;
  localError.value = '';
  await mutateRoom('删除怪物预设', ({ revision }) => (
    api.rooms.deleteMonster(monster.id, revision)
  ), { successMessage: '怪物预设已删除。' });
}
</script>

<template>
  <div v-if="current && isOwner" class="adv-tab-pane">
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>怪物预设 <small>{{ monsters.length }} 个</small></h2>
          <p class="adv-hint">预设归当前房间所有；加入遭遇时会复制成独立怪物动态对象，后续修改预设不影响已加入的怪物。</p>
        </div>
        <div class="adv-actions">
          <span v-if="!isOwner" class="adv-badge">仅房主可维护</span>
          <button v-else type="button" class="adv-btn primary small" @click="visible ? (visible = false) : openCreate()">
            {{ visible ? '收起表单' : '+ 新建怪物预设' }}
          </button>
        </div>
      </div>

      <form v-if="visible" class="adv-form adv-monster-form" @submit.prevent="submitMonster">
        <h3>{{ editingId ? '编辑怪物预设' : '新建怪物预设' }}</h3>
        <p v-if="localError" class="adv-alert adv-alert-error">{{ localError }}</p>
        <div class="adv-form-grid three">
          <label class="adv-field">
            <span>名称 *</span>
            <input v-model="form.name" class="adv-input" type="text" placeholder="例如：地精掠夺者" />
          </label>
          <label class="adv-field">
            <span>图标（emoji 或短文本）</span>
            <input v-model="form.icon" class="adv-input" type="text" placeholder="👹 / goblin.png" />
          </label>
          <label class="adv-field">
            <span>颜色</span>
            <div class="adv-color-field">
              <input v-model="form.color" class="adv-input" type="text" placeholder="#4a8" />
              <input v-model="form.color" type="color" aria-label="选择颜色" />
            </div>
          </label>
        </div>
        <div class="adv-form-grid four">
          <label class="adv-field">
            <span>maxHp *</span>
            <input v-model.number="form.maxHp" class="adv-input" type="number" min="1" step="1" />
          </label>
          <label class="adv-field">
            <span>armor</span>
            <input v-model.number="form.armor" class="adv-input" type="number" min="0" step="1" />
          </label>
          <label class="adv-field">
            <span>initiativeBonus</span>
            <input v-model.number="form.initiativeBonus" class="adv-input" type="number" step="1" />
          </label>
          <label class="adv-field">
            <span>movementCells（米）</span>
            <input v-model.number="form.movementCells" class="adv-input" type="number" min="1" step="1" />
          </label>
        </div>

        <!-- 体型 / 不规则占地形状编辑器 -->
        <div class="adv-subpanel">
          <div class="adv-subpanel-head">
            <div>
              <b>占地形状 footprint</b>
              <span class="adv-hint" style="margin-left:8px;">
                {{ footprintSummary(form.footprint) }}（0.5m 细格下 1 标准角色 = 2×2 格；支持点选任意不规则形状）
              </span>
            </div>
            <button
              v-if="form.footprint.length"
              type="button"
              class="adv-btn ghost small"
              @click="normalizeFormFootprint"
            >左上角对齐</button>
          </div>

          <div class="adv-footprint-editor">
            <div class="adv-footprint-presets">
              <button
                v-for="preset in FOOTPRINT_PRESETS"
                :key="preset.id"
                type="button"
                class="adv-cat-btn"
                @click="applyFootprintPreset(preset)"
              >
                {{ preset.label }}
              </button>
            </div>
            <div class="adv-footprint-grid-wrap">
              <div
                class="adv-footprint-grid"
                :style="{ gridTemplateColumns: `repeat(${FOOTPRINT_GRID_SIZE}, 24px)` }"
              >
                <button
                  v-for="cell in footprintBoardCells"
                  :key="cell.key"
                  type="button"
                  class="adv-footprint-cell"
                  :class="{ active: cell.active }"
                  :style="cell.active && form.color ? { backgroundColor: form.color, borderColor: form.color } : {}"
                  :title="`偏移 (${cell.dx}, ${cell.dy})`"
                  @click="toggleFootprintCell(cell.dx, cell.dy)"
                ></button>
              </div>
              <span class="adv-hint">点击小格绘制任意形状；全部清空 = 沿用标准角色默认占位。保存时自动向左上角对齐。</span>
            </div>
          </div>
        </div>

        <div class="adv-subpanel">
          <div class="adv-subpanel-head">
            <b>攻击列表 attacks</b>
            <button type="button" class="adv-btn ghost small" @click="addAttack">+ 添加攻击</button>
          </div>
          <p v-if="!form.attacks.length" class="adv-hint">暂无攻击；加入遭遇后仍可添加，但怪物没有攻击可用。</p>
          <div v-for="(attack, index) in form.attacks" :key="index" class="adv-attack-edit">
            <div class="adv-form-grid four">
              <label class="adv-field">
                <span>攻击 id</span>
                <input v-model="attack.id" class="adv-input" type="text" placeholder="claw" />
              </label>
              <label class="adv-field">
                <span>名称</span>
                <input v-model="attack.name" class="adv-input" type="text" placeholder="生锈短刃" />
              </label>
              <label class="adv-field">
                <span>dp（攻击检定）</span>
                <input v-model.number="attack.dp" class="adv-input" type="number" min="0" step="1" />
              </label>
              <label class="adv-field">
                <span>damageCap（空=不截断）</span>
                <input v-model.number="attack.damageCap" class="adv-input" type="number" min="0" step="1" placeholder="null" />
              </label>
            </div>
            <div class="adv-form-grid five">
              <label class="adv-field">
                <span>extraSuccess</span>
                <input v-model.number="attack.extraSuccess" class="adv-input" type="number" min="0" step="1" />
              </label>
              <label class="adv-field">
                <span>rangeCells（米）</span>
                <input v-model.number="attack.rangeCells" class="adv-input" type="number" min="1" step="1" />
              </label>
              <label class="adv-field">
                <span>damageType</span>
                <input v-model="attack.damageType" class="adv-input" type="text" placeholder="physical / energy" />
              </label>
              <label class="adv-field">
                <span>severity</span>
                <select v-model="attack.severity" class="adv-input">
                  <option value="B">B 轻伤</option>
                  <option value="L">L 重伤</option>
                  <option value="A">A 恶化</option>
                </select>
              </label>
              <div class="adv-field adv-field-end">
                <button type="button" class="adv-btn danger-ghost small" @click="removeAttack(index)">移除攻击</button>
              </div>
            </div>
          </div>
        </div>

        <label class="adv-field">
          <span>备注 note</span>
          <textarea v-model="form.note" class="adv-input" rows="2" placeholder="战术、弱点或掉落说明（可选）"></textarea>
        </label>

        <div class="adv-actions">
          <button type="submit" class="adv-btn primary" :disabled="!isOwner || roomState.busy">
            {{ roomState.busy ? '保存中…' : (editingId ? '保存预设修改' : '创建怪物预设') }}
          </button>
          <button type="button" class="adv-btn ghost" @click="visible = false">取消</button>
        </div>
      </form>
    </section>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <h2>预设列表</h2>
      </div>
      <div v-if="!monsters.length" class="adv-state-box adv-empty">
        <strong>还没有怪物预设</strong>
        <span>创建至少一个预设后，才能在战斗遭遇中添加怪物单位。</span>
      </div>
      <div v-else class="adv-monster-grid">
        <article
          v-for="monster in monsters"
          :key="monster.id"
          class="adv-monster-card"
          :style="{ borderTopColor: monster.color || undefined }"
        >
          <div class="adv-monster-head">
            <span class="adv-avatar" :style="{ background: monster.color || undefined }">{{ monster.icon || monster.name.slice(0, 1) }}</span>
            <div>
              <h3>{{ monster.name }}</h3>
              <p class="adv-hint">
                防御 {{ monster.armor }} · 最大生命 {{ monster.maxHp }} · 先攻 +{{ monster.initiativeBonus }} · 移动 {{ monster.movementCells }} 米
                · 体型：{{ footprintSummary(monster.footprint) }}
              </p>
            </div>
          </div>
          <div v-if="monster.attacks && monster.attacks.length" class="adv-attack-list">
            <div v-for="attack in monster.attacks" :key="`${attack.kind}-${attack.id}`" class="adv-attack-row">
              <b>{{ attack.name }}</b>
              <span class="adv-hint">{{ attack.id }} · dp {{ attack.dp }} · 上限 {{ attack.damageCap ?? '不截断' }} · 附加 {{ attack.extraSuccess }} · 射程 {{ attack.rangeCells }} 米 · {{ attack.damageType }} · {{ attack.severity }}</span>
            </div>
          </div>
          <p v-else class="adv-hint">没有配置攻击。</p>
          <p v-if="monster.note" class="adv-monster-note">{{ monster.note }}</p>
          <div v-if="isOwner" class="adv-actions">
            <button type="button" class="adv-btn ghost small" @click="openEdit(monster)">编辑</button>
            <button type="button" class="adv-btn danger-ghost small" :disabled="roomState.busy" @click="removeMonster(monster)">删除</button>
          </div>
        </article>
      </div>
    </section>
  </div>
</template>
