<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { api } from '../js/backend-api.js';
import { backend, mutateRoom, roomState } from '../js/room-store.js';
import { ensureMapImage, mapImages } from '../js/map-images.js';
import { toInteger } from '../js/room-utils.js';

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
  widthCells: 16,
  heightCells: 16,
  fileName: '',
  mimeType: '',
  imageBase64: '',
  previewUrl: '',
});

const editingId = ref('');
const editForm = reactive({ name: '', widthCells: 1, heightCells: 1 });

watch([() => maps.value.map((map) => map.id).join(','), isOwner], () => {
  if (!isOwner.value) return;
  for (const map of maps.value) ensureMapImage(map.id);
}, { immediate: true });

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
  upload.widthCells = 16;
  upload.heightCells = 16;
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
    if (w < 1 || h < 1) {
      localError.value = '战斗地图的宽、高必须是正整数格。';
      return;
    }
    // 只有宽高真正变化时才提交，避免未改尺寸但地图已被遭遇引用时被后端判定冲突。
    if (w !== map.widthCells || h !== map.heightCells) {
      payload.widthCells = w;
      payload.heightCells = h;
    }
  }
  const response = await mutateRoom('更新地图', ({ revision }) => (
    api.rooms.updateMap(map.id, { revision, ...payload })
  ), { successMessage: '地图信息已更新。' });
  if (response) cancelEdit();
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
          <p class="adv-hint">图片以 JSON base64 发送；支持 PNG / JPEG / WebP，原图 ≤ 5 MiB。scene 用于探索，battle 带格数供战斗定位。</p>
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
        <div v-if="upload.kind === 'battle'" class="adv-form-grid two">
          <label class="adv-field">
            <span>宽（格）*</span>
            <input v-model="upload.widthCells" class="adv-input" type="number" min="1" step="1" :disabled="!isOwner" />
          </label>
          <label class="adv-field">
            <span>高（格）*</span>
            <input v-model="upload.heightCells" class="adv-input" type="number" min="1" step="1" :disabled="!isOwner" />
          </label>
        </div>
        <div v-if="upload.previewUrl" class="adv-upload-preview">
          <img :src="upload.previewUrl" alt="待上传地图预览" />
          <div>
            <b>{{ upload.fileName }}</b>
            <span>{{ upload.mimeType }}</span>
            <span v-if="upload.kind === 'battle'">{{ upload.widthCells }} × {{ upload.heightCells }} 格</span>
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
              <div v-if="map.kind === 'battle'" class="adv-form-grid two">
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
                <template v-if="map.kind === 'battle'">{{ map.widthCells }} × {{ map.heightCells }} 格</template>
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
                <button type="button" class="adv-btn ghost small" @click="startEdit(map)">改名 / 改尺寸</button>
                <button type="button" class="adv-btn danger-ghost small" :disabled="roomState.busy" @click="removeMap(map)">删除</button>
              </div>
            </template>
          </div>
        </article>
      </div>
    </section>
  </div>
</template>
