<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { api } from '../js/backend-api.js';
import { backend, mutateRoom, roomState } from '../js/room-store.js';
import { ensureMapImage, mapImages } from '../js/map-images.js';
import { elevationFillColor, toInteger } from '../js/room-utils.js';

const current = computed(() => roomState.current);
const room = computed(() => current.value && current.value.room);
const maps = computed(() => (
  isOwner.value && Array.isArray(current.value?.maps) ? current.value.maps : []
));
const isOwner = computed(() => !!(
  current.value && backend.user && room.value && room.value.ownerUserId === backend.user.id
));

const localError = ref('');
const fileInputKey = ref(0);
const upload = reactive({
  name: '',
  kind: 'scene',
  widthCells: 24,
  heightCells: 24,
  gridScale: 2,
  fileName: '',
  mimeType: '',
  imageBase64: '',
  previewUrl: '',
});

const editingId = ref('');
const editForm = reactive({ name: '', widthCells: 24, heightCells: 24, gridScale: 2 });

// 地图格子海拔画板状态（仅在地图管理页编辑）
const elevModalMapId = ref('');
const elevDraft = ref({});
const elevBrush = ref(1);
const elevPainting = ref(false);
const ELEV_PRESETS = [-3, -2, -1, 0, 1, 2, 3, 4];

const elevModalMap = computed(() => (
  maps.value.find((m) => m.id === elevModalMapId.value) || null
));
const elevCellsList = computed(() => {
  const map = elevModalMap.value;
  if (!map || map.kind !== 'battle') return [];
  const cells = [];
  for (let y = 0; y < map.heightCells; y += 1) {
    for (let x = 0; x < map.widthCells; x += 1) {
      const key = `${x},${y}`;
      const val = toInteger(elevDraft.value[key], 0);
      cells.push({ key, x, y, val });
    }
  }
  return cells;
});
const elevNonZeroCount = computed(() => Object.keys(elevDraft.value || {}).length);

watch([() => maps.value.map((map) => map.id).join(','), isOwner], () => {
  if (!isOwner.value) return;
  for (const map of maps.value) ensureMapImage(map.id);
}, { immediate: true });

function gridScaleLabel(scale) {
  return scale === 2 ? '0.5 米细格（1 角色 = 2×2 格）' : '1 米标准格（1 角色 = 1×1 格）';
}

function elevationCount(map) {
  if (!map || !map.elevation || typeof map.elevation !== 'object') return 0;
  return Object.keys(map.elevation).length;
}

function fileSelected(event) {
  localError.value = '';
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    localError.value = '只支持 PNG、JPEG 或 WebP 图片。';
    event.target.value = '';
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    localError.value = '图片超过 5 MiB 上限，请压缩后再上传。';
    event.target.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const result = String(reader.result || '');
    const comma = result.indexOf(',');
    upload.imageBase64 = comma >= 0 ? result.slice(comma + 1) : result;
    upload.mimeType = file.type;
    upload.fileName = file.name;
    upload.previewUrl = result;
    if (!upload.name.trim()) upload.name = file.name.replace(/\.[^.]+$/, '');
  };
  reader.onerror = () => {
    localError.value = '读取图片文件失败，请重试。';
  };
  reader.readAsDataURL(file);
}

function resetUpload() {
  upload.name = '';
  upload.kind = 'scene';
  upload.widthCells = 24;
  upload.heightCells = 24;
  upload.gridScale = 2;
  upload.fileName = '';
  upload.mimeType = '';
  upload.imageBase64 = '';
  upload.previewUrl = '';
  fileInputKey.value += 1;
}

async function submitUpload() {
  localError.value = '';
  if (!isOwner.value) return;
  if (!upload.name.trim()) {
    localError.value = '请填写地图名称。';
    return;
  }
  if (!upload.imageBase64 || !upload.mimeType) {
    localError.value = '请选择要上传的图片（PNG / JPEG / WebP，≤ 5 MiB）。';
    return;
  }
  if (upload.kind === 'battle' && (
    toInteger(upload.widthCells, 0) < 1 || toInteger(upload.heightCells, 0) < 1
  )) {
    localError.value = '战斗地图的宽、高必须是正整数格。';
    return;
  }
  const payload = {
    name: upload.name.trim(),
    kind: upload.kind,
    mimeType: upload.mimeType,
    imageBase64: upload.imageBase64,
  };
  if (upload.kind === 'battle') {
    payload.widthCells = toInteger(upload.widthCells, 1);
    payload.heightCells = toInteger(upload.heightCells, 1);
    payload.gridScale = toInteger(upload.gridScale, 2) === 2 ? 2 : 1;
  }
  const response = await mutateRoom('上传地图', ({ revision, roomId }) => (
    api.rooms.uploadMap(roomId, { revision, ...payload })
  ), { successMessage: '地图已上传。' });
  if (response) resetUpload();
}

function startEdit(map) {
  editingId.value = map.id;
  editForm.name = map.name;
  editForm.widthCells = map.widthCells || 1;
  editForm.heightCells = map.heightCells || 1;
  editForm.gridScale = map.gridScale === 2 ? 2 : 1;
}

function cancelEdit() {
  editingId.value = '';
}

async function saveEdit(map) {
  localError.value = '';
  if (!isOwner.value) return;
  if (!editForm.name.trim()) {
    localError.value = '地图名称不能为空。';
    return;
  }
  const payload = { name: editForm.name.trim() };
  if (map.kind === 'battle') {
    const w = toInteger(editForm.widthCells, 0);
    const h = toInteger(editForm.heightCells, 0);
    const scale = toInteger(editForm.gridScale, 1) === 2 ? 2 : 1;
    if (w < 1 || h < 1) {
      localError.value = '战斗地图的宽、高必须是正整数格。';
      return;
    }
    if (w !== map.widthCells || h !== map.heightCells) {
      payload.widthCells = w;
      payload.heightCells = h;
    }
    if (scale !== (map.gridScale === 2 ? 2 : 1)) {
      payload.gridScale = scale;
    }
  }
  const response = await mutateRoom('更新地图', ({ revision }) => (
    api.rooms.updateMap(map.id, { revision, ...payload })
  ), { successMessage: '地图信息已更新。' });
  if (response) cancelEdit();
}

function openElevationEditor(map) {
  if (!map || map.kind !== 'battle') return;
  localError.value = '';
  ensureMapImage(map.id);
  elevModalMapId.value = map.id;
  elevDraft.value = { ...(map.elevation || {}) };
  elevBrush.value = 1;
  elevPainting.value = false;
}

function closeElevationEditor() {
  elevModalMapId.value = '';
  elevPainting.value = false;
}

function paintElevationCell(key) {
  const val = Math.max(-99, Math.min(99, toInteger(elevBrush.value, 0)));
  const next = { ...elevDraft.value };
  if (val === 0) delete next[key];
  else next[key] = val;
  elevDraft.value = next;
}

function onElevationMouseDown(key) {
  elevPainting.value = true;
  paintElevationCell(key);
}

function onElevationMouseEnter(key) {
  if (!elevPainting.value) return;
  paintElevationCell(key);
}

function stopElevationPainting() {
  elevPainting.value = false;
}

function clearAllElevation() {
  elevDraft.value = {};
}

async function saveElevation() {
  const map = elevModalMap.value;
  if (!map || !isOwner.value) return;
  localError.value = '';
  const response = await mutateRoom('保存地图海拔', ({ revision }) => (
    api.rooms.updateMap(map.id, { revision, elevation: elevDraft.value })
  ), { successMessage: `地图「${map.name}」海拔已保存（共 ${elevNonZeroCount.value} 格）。` });
  if (response) closeElevationEditor();
}

async function selectScene(mapId) {
  localError.value = '';
  if (!isOwner.value) return;
  await mutateRoom(mapId ? '选择探索场景' : '清除探索场景', ({ revision, roomId }) => (
    api.rooms.setScene(roomId, { revision, mapId })
  ), { successMessage: mapId ? '已切换当前探索场景。' : '已清除探索场景。' });
}

async function removeMap(map) {
  if (!isOwner.value) return;
  if (!window.confirm(`确定删除地图「${map.name}」吗？`)) return;
  localError.value = '';
  await mutateRoom('删除地图', ({ revision }) => api.rooms.deleteMap(map.id, revision), {
    successMessage: '地图已删除。',
  });
}
</script>

<template>
  <div v-if="current && isOwner" class="adv-tab-pane">
    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>上传地图</h2>
          <p class="adv-hint">图片以 JSON base64 发送；支持 PNG / JPEG / WebP，原图 ≤ 5 MiB。战斗地图推荐使用 0.5 米细格（1 格 = 1/4 角色，便于精确定位与多格怪物）。</p>
        </div>
        <span v-if="!isOwner" class="adv-badge">仅房主可操作</span>
      </div>

      <p v-if="localError" class="adv-alert adv-alert-error">{{ localError }}</p>
      <form class="adv-form" @submit.prevent="submitUpload">
        <div class="adv-form-grid three">
          <label class="adv-field">
            <span>地图名称 *</span>
            <input v-model="upload.name" class="adv-input" type="text" :disabled="!isOwner" placeholder="例如：幽暗森林入口" />
          </label>
          <label class="adv-field">
            <span>地图类型</span>
            <select v-model="upload.kind" class="adv-input" :disabled="!isOwner">
              <option value="scene">scene · 探索场景地图</option>
              <option value="battle">battle · 战斗网格地图</option>
            </select>
          </label>
          <label class="adv-field">
            <span>图片文件（≤ 5 MiB）</span>
            <input
              :key="fileInputKey"
              class="adv-input adv-file-input"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              :disabled="!isOwner"
              @change="fileSelected"
            />
          </label>
        </div>
        <div v-if="upload.kind === 'battle'" class="adv-form-grid three">
          <label class="adv-field">
            <span>网格精度（格/米）</span>
            <select v-model.number="upload.gridScale" class="adv-input" :disabled="!isOwner">
              <option :value="2">0.5 米细格（推荐 · 1 角色 = 2×2 格）</option>
              <option :value="1">1 米标准格（传统 · 1 角色 = 1×1 格）</option>
            </select>
          </label>
          <label class="adv-field">
            <span>宽（{{ upload.gridScale === 2 ? '细格，2 格=1 米' : '格' }}）*</span>
            <input v-model="upload.widthCells" class="adv-input" type="number" min="1" step="1" :disabled="!isOwner" />
          </label>
          <label class="adv-field">
            <span>高（{{ upload.gridScale === 2 ? '细格，2 格=1 米' : '格' }}）*</span>
            <input v-model="upload.heightCells" class="adv-input" type="number" min="1" step="1" :disabled="!isOwner" />
          </label>
        </div>
        <div v-if="upload.previewUrl" class="adv-upload-preview">
          <img :src="upload.previewUrl" alt="待上传地图预览" />
          <div>
            <b>{{ upload.fileName }}</b>
            <span>{{ upload.mimeType }}</span>
            <span v-if="upload.kind === 'battle'">
              {{ upload.widthCells }} × {{ upload.heightCells }} 格 · {{ gridScaleLabel(upload.gridScale) }}
            </span>
          </div>
        </div>
        <div class="adv-actions">
          <button type="submit" class="adv-btn primary" :disabled="!isOwner || roomState.busy">
            {{ roomState.busy ? '处理中…' : '上传地图' }}
          </button>
          <button v-if="upload.previewUrl" type="button" class="adv-btn ghost small" @click="resetUpload">清空表单</button>
          <span class="adv-hint">{{ upload.imageBase64 ? '图片已读取，可提交上传。' : '请选择图片。' }}</span>
        </div>
      </form>
    </section>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>房间地图 <small>{{ maps.length }} 张</small></h2>
          <p class="adv-hint">当前探索场景：{{ room && room.sceneMapId ? (maps.find((m) => m.id === room.sceneMapId)?.name || room.sceneMapId) : '未选择' }}</p>
        </div>
        <button
          v-if="isOwner && room && room.sceneMapId"
          type="button"
          class="adv-btn ghost small"
          :disabled="roomState.busy"
          @click="selectScene(null)"
        >清除探索场景</button>
      </div>

      <div v-if="!maps.length" class="adv-state-box adv-empty">
        <strong>还没有地图</strong>
        <span>上传一张 scene 探索地图和一张 battle 战斗地图开始冒险。</span>
      </div>

      <div v-else class="adv-map-grid">
        <article v-for="map in maps" :key="map.id" class="adv-map-card">
          <div class="adv-map-thumb" @click="ensureMapImage(map.id)">
            <img v-if="mapImages.urls[map.id]" :src="mapImages.urls[map.id]" :alt="map.name" />
            <div v-else class="adv-map-placeholder">
              {{ mapImages.loading[map.id] ? '加载图片中…' : (mapImages.errors[map.id] || '无图片预览') }}
            </div>
            <span class="adv-map-kind" :class="map.kind === 'battle' ? 'battle' : 'scene'">
              {{ map.kind === 'battle' ? '战斗地图' : '探索地图' }}
            </span>
            <span v-if="room && room.sceneMapId === map.id" class="adv-map-current">当前场景</span>
          </div>
          <div class="adv-map-body">
            <template v-if="editingId === map.id">
              <label class="adv-field">
                <span>名称</span>
                <input v-model="editForm.name" class="adv-input" type="text" />
              </label>
              <div v-if="map.kind === 'battle'" class="adv-form-grid three">
                <label class="adv-field">
                  <span>网格精度</span>
                  <select v-model.number="editForm.gridScale" class="adv-input">
                    <option :value="2">0.5 米细格</option>
                    <option :value="1">1 米标准格</option>
                  </select>
                </label>
                <label class="adv-field">
                  <span>宽（格）</span>
                  <input v-model="editForm.widthCells" class="adv-input" type="number" min="1" step="1" />
                </label>
                <label class="adv-field">
                  <span>高（格）</span>
                  <input v-model="editForm.heightCells" class="adv-input" type="number" min="1" step="1" />
                </label>
              </div>
              <div class="adv-actions">
                <button type="button" class="adv-btn primary small" :disabled="roomState.busy" @click="saveEdit(map)">保存</button>
                <button type="button" class="adv-btn ghost small" @click="cancelEdit">取消</button>
              </div>
            </template>
            <template v-else>
              <h3>{{ map.name }}</h3>
              <p class="adv-hint">
                {{ map.mimeType }} ·
                <template v-if="map.kind === 'battle'">
                  {{ map.widthCells }} × {{ map.heightCells }} 格 · {{ gridScaleLabel(map.gridScale) }}
                  · 已标海拔 {{ elevationCount(map) }} 格
                </template>
                <template v-else>场景图，无网格宽高</template>
              </p>
              <div v-if="isOwner" class="adv-actions wrap">
                <button
                  v-if="map.kind === 'scene' && (!room || room.sceneMapId !== map.id)"
                  type="button"
                  class="adv-btn primary small"
                  :disabled="roomState.busy"
                  @click="selectScene(map.id)"
                >设为探索场景</button>
                <button
                  v-if="map.kind === 'battle'"
                  type="button"
                  class="adv-btn primary small"
                  @click="openElevationEditor(map)"
                >编辑格子海拔</button>
                <button type="button" class="adv-btn ghost small" @click="startEdit(map)">改名 / 改尺寸</button>
                <button type="button" class="adv-btn danger-ghost small" :disabled="roomState.busy" @click="removeMap(map)">删除</button>
              </div>
            </template>
          </div>
        </article>
      </div>
    </section>

    <!-- 地图格子海拔画板弹窗（仅在地图管理页编辑） -->
    <div
      v-if="elevModalMap"
      class="adv-editor-modal-backdrop"
      @mouseup="stopElevationPainting"
      @mouseleave="stopElevationPainting"
      @click.self="closeElevationEditor"
    >
      <div class="adv-editor-modal adv-editor-modal-lg" role="dialog" aria-modal="true" aria-label="编辑地图格子海拔">
        <div class="adv-panel-head">
          <div>
            <h3>编辑地图海拔 · {{ elevModalMap.name }}</h3>
            <p class="adv-hint">
              {{ elevModalMap.widthCells }} × {{ elevModalMap.heightCells }} 格（{{ gridScaleLabel(elevModalMap.gridScale) }}）
              · 点击或按住拖拽涂抹海拔值（单位：米；0 表示默认平地）。已标注 {{ elevNonZeroCount }} 格。
            </p>
          </div>
          <button type="button" class="adv-btn ghost small" @click="closeElevationEditor">关闭</button>
        </div>

        <div class="adv-elev-toolbar">
          <span class="adv-hint">画笔海拔：</span>
          <button
            v-for="val in ELEV_PRESETS"
            :key="val"
            type="button"
            class="adv-cat-btn"
            :class="{ active: elevBrush === val }"
            @click="elevBrush = val"
          >
            {{ val > 0 ? `+${val}m` : (val === 0 ? '0 清除' : `${val}m`) }}
          </button>
          <label class="adv-elev-custom">
            <span>自定义</span>
            <input v-model.number="elevBrush" class="adv-input" type="number" min="-99" max="99" step="1" />
          </label>
          <button type="button" class="adv-btn danger-ghost small" @click="clearAllElevation">清空全部</button>
        </div>

        <div class="adv-elev-board-wrap">
          <div
            class="adv-elev-board"
            :style="{
              aspectRatio: `${elevModalMap.widthCells} / ${elevModalMap.heightCells}`,
              width: `min(100%, calc(56vh * ${elevModalMap.widthCells / Math.max(1, elevModalMap.heightCells)}))`,
              gridTemplateColumns: `repeat(${elevModalMap.widthCells}, 1fr)`,
              gridTemplateRows: `repeat(${elevModalMap.heightCells}, 1fr)`,
            }"
          >
            <img
              v-if="mapImages.urls[elevModalMap.id]"
              class="adv-elev-bg"
              :src="mapImages.urls[elevModalMap.id]"
              :alt="elevModalMap.name"
              draggable="false"
            />
            <div
              v-for="cell in elevCellsList"
              :key="cell.key"
              class="adv-elev-cell"
              :class="{ 'has-elev': cell.val !== 0 }"
              :style="{ backgroundColor: elevationFillColor(cell.val) }"
              :title="`(${cell.x}, ${cell.y}) 海拔 ${cell.val >= 0 ? '+' : ''}${cell.val}m`"
              @mousedown.prevent="onElevationMouseDown(cell.key)"
              @mouseenter="onElevationMouseEnter(cell.key)"
            >
              <span v-if="cell.val !== 0">{{ cell.val > 0 ? `+${cell.val}` : cell.val }}</span>
            </div>
          </div>
        </div>

        <div class="adv-actions" style="justify-content:flex-end;margin-top:12px;">
          <button type="button" class="adv-btn ghost" @click="closeElevationEditor">取消</button>
          <button type="button" class="adv-btn primary" :disabled="roomState.busy" @click="saveElevation">
            {{ roomState.busy ? '保存中…' : '保存海拔' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
