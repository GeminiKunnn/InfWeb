<script setup>
import { computed, reactive, ref } from 'vue';
import RewardFields from './RewardFields.vue';
import { api } from '../js/backend-api.js';
import { backend, mutateRoom, roomState } from '../js/room-store.js';
import {
  cloneReward,
  emptyReward,
  formatDateText,
  rewardMatchesStaged,
  rewardSummaryText,
  sumRewardAllocations,
  toInteger,
} from '../js/room-utils.js';

const current = computed(() => roomState.current);
const room = computed(() => current.value && current.value.room);
const isOwner = computed(() => !!(
  current.value && backend.user && room.value && room.value.ownerUserId === backend.user.id
));
const rewards = computed(() => (
  isOwner.value && Array.isArray(current.value?.rewards) ? current.value.rewards : []
));
const characterActors = computed(() => (
  isOwner.value && Array.isArray(current.value?.actors)
    ? current.value.actors.filter((actor) => actor.kind === 'character' && actor.characterId)
    : []
));

const localError = ref('');
const createVisible = ref(false);
const createForm = reactive({ title: '', note: '', rewards: emptyReward() });
const editingRewardId = ref('');
const editForm = reactive({ title: '', note: '', rewards: emptyReward() });
const settlingRewardId = ref('');
const settleAllocations = ref([]);

const selectedReward = computed(() => (
  rewards.value.find((reward) => reward.id === settlingRewardId.value) || null
));
const settleTotals = computed(() => sumRewardAllocations(settleAllocations.value));
const settleActorsValid = computed(() => {
  if (!settleAllocations.value.length) return false;
  const ids = settleAllocations.value.map((allocation) => allocation.actorId);
  if (ids.some((id) => !id)) return false;
  return new Set(ids).size === ids.length;
});
const settleMatches = computed(() => !!(
  selectedReward.value && rewardMatchesStaged(settleAllocations.value, selectedReward.value.rewards)
));
const settleValidationMessage = computed(() => {
  if (!settleAllocations.value.length) return '至少需要一个分配对象。';
  if (settleAllocations.value.some((allocation) => !allocation.actorId)) return '请为每一项分配选择角色动态对象。';
  if (!settleActorsValid.value) return '同一角色动态对象不能重复分配。';
  if (!settleMatches.value) return '当前分配合计与暂存奖励不完全一致（dStory / score / xp / items 都必须逐项相等）。';
  return '';
});
const canSettle = computed(() => (
  !!selectedReward.value && settleActorsValid.value && settleMatches.value && !roomState.busy
));

function statusLabel(status) {
  if (status === 'pending') return '待处理 pending';
  if (status === 'settled') return '已结算 settled';
  if (status === 'discarded') return '已作废 discarded';
  return status;
}

function statusClass(status) {
  if (status === 'pending') return 'adv-badge-warn';
  if (status === 'settled') return 'adv-badge-ok';
  return '';
}

function actorName(actorId) {
  if (!current.value) return actorId || '未选择';
  const actor = current.value.actors.find((item) => item.id === actorId);
  return actor ? actor.name : (actorId || '未选择');
}

function actorLabel(actor) {
  const controller = current.value && current.value.members.find((m) => m.userId === actor.controllerUserId);
  return `${actor.name}${controller ? ` · 控制者 ${controller.username}` : ''}`;
}

function openCreate() {
  localError.value = '';
  createForm.title = '';
  createForm.note = '';
  createForm.rewards = emptyReward();
  createVisible.value = true;
}

async function submitCreate() {
  localError.value = '';
  if (!isOwner.value) return;
  if (!createForm.title.trim()) {
    localError.value = '请输入奖励账目标题。';
    return;
  }
  const response = await mutateRoom('手动创建奖励', ({ revision, roomId }) => (
    api.rooms.createReward(roomId, {
      revision,
      title: createForm.title.trim(),
      note: createForm.note,
      rewards: cloneReward(createForm.rewards),
    })
  ), { successMessage: '奖励账目已创建为 pending。' });
  if (response) {
    createVisible.value = false;
    createForm.title = '';
    createForm.note = '';
    createForm.rewards = emptyReward();
  }
}

function startEdit(reward) {
  localError.value = '';
  editingRewardId.value = reward.id;
  editForm.title = reward.title;
  editForm.note = reward.note || '';
  editForm.rewards = cloneReward(reward.rewards);
}

async function saveEdit(reward) {
  localError.value = '';
  if (!isOwner.value) return;
  if (!editForm.title.trim()) {
    localError.value = '奖励账目标题不能为空。';
    return;
  }
  const response = await mutateRoom('编辑待处理奖励', ({ revision, roomId }) => (
    api.rooms.updateReward(roomId, reward.id, {
      revision,
      title: editForm.title.trim(),
      note: editForm.note,
      rewards: cloneReward(editForm.rewards),
    })
  ), { successMessage: '奖励账目已更新。' });
  if (response) editingRewardId.value = '';
}

async function discardReward(reward) {
  if (!isOwner.value) return;
  if (!window.confirm(`确定作废奖励账目「${reward.title}」吗？作废后不可再编辑或结算。`)) return;
  localError.value = '';
  await mutateRoom('作废奖励', ({ revision, roomId }) => (
    api.rooms.discardReward(roomId, reward.id, revision)
  ), { successMessage: '奖励账目已作废。' });
}

function openSettle(reward) {
  localError.value = '';
  settlingRewardId.value = reward.id;
  const firstActor = characterActors.value[0];
  settleAllocations.value = [{
    actorId: firstActor ? firstActor.id : '',
    ...cloneReward(reward.rewards),
  }];
}

function addAllocation() {
  settleAllocations.value.push({ actorId: '', ...emptyReward() });
}

function fillAllocation(index) {
  if (!selectedReward.value) return;
  Object.assign(settleAllocations.value[index], cloneReward(selectedReward.value.rewards));
}

function clearAllocation(index) {
  Object.assign(settleAllocations.value[index], emptyReward());
}

function removeAllocation(index) {
  settleAllocations.value.splice(index, 1);
}

function cleanAllocation(allocation) {
  return {
    actorId: allocation.actorId,
    dStory: Math.max(0, toInteger(allocation.dStory, 0)),
    score: Math.max(0, toInteger(allocation.score, 0)),
    xp: Math.max(0, toInteger(allocation.xp, 0)),
    items: (Array.isArray(allocation.items) ? allocation.items : [])
      .filter((item) => item && item.itemId && toInteger(item.qty, 0) > 0)
      .map((item) => ({ itemId: item.itemId, qty: Math.max(1, toInteger(item.qty, 1)) })),
  };
}

async function settleReward() {
  localError.value = '';
  if (!selectedReward.value || !isOwner.value) return;
  if (!canSettle.value) {
    localError.value = settleValidationMessage.value || '当前分配无法结算。';
    return;
  }
  const allocations = settleAllocations.value.map(cleanAllocation);
  const response = await mutateRoom('结算并写回角色卡', ({ revision, roomId }) => (
    api.rooms.settleReward(roomId, selectedReward.value.id, { revision, allocations })
  ), { successMessage: '奖励已结算并写回关联角色卡（progress / inventory 已递增角色卡 revision）。' });
  if (response) {
    settlingRewardId.value = '';
    settleAllocations.value = [];
  }
}
</script>

<template>
  <div v-if="current && isOwner" class="adv-tab-pane">
    <p v-if="localError" class="adv-alert adv-alert-error">{{ localError }}</p>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>手动创建奖励账目</h2>
          <p class="adv-hint">战斗以 victory 结束时后端自动生成 pending 账目；房主也可手动创建其他奖励。只有待处理账目可编辑、作废或结算。</p>
        </div>
        <div class="adv-actions">
          <span v-if="!isOwner" class="adv-badge">仅房主可操作</span>
          <button v-else type="button" class="adv-btn primary small" @click="createVisible ? (createVisible = false) : openCreate()">
            {{ createVisible ? '收起创建表单' : '+ 新建奖励账目' }}
          </button>
        </div>
      </div>

      <form v-if="createVisible" class="adv-form" @submit.prevent="submitCreate">
        <div class="adv-form-grid two">
          <label class="adv-field">
            <span>标题 *</span>
            <input v-model="createForm.title" class="adv-input" type="text" placeholder="例如：支线委托 · 寻回药草" />
          </label>
          <label class="adv-field">
            <span>说明 note</span>
            <input v-model="createForm.note" class="adv-input" type="text" placeholder="奖励来源或主持人备注（可选）" />
          </label>
        </div>
        <RewardFields v-model="createForm.rewards" label="奖励内容" />
        <div class="adv-actions">
          <button type="submit" class="adv-btn primary" :disabled="roomState.busy">创建 pending 奖励</button>
          <button type="button" class="adv-btn ghost" @click="createVisible = false">取消</button>
        </div>
      </form>
    </section>

    <section class="adv-panel">
      <div class="adv-panel-head">
        <div>
          <h2>奖励账目 <small>{{ rewards.length }} 笔</small></h2>
          <p class="adv-hint">结算时所有分配的 dStory / score / xp / items 合计必须与暂存奖励完全一致；写回角色卡 progress 与 inventory，基础属性、资源与技能不变。</p>
        </div>
      </div>

      <div v-if="!rewards.length" class="adv-state-box adv-empty">
        <strong>暂无奖励账目</strong>
        <span>以胜利结束遭遇会自动生成；也可以由房主手动创建。</span>
      </div>

      <div v-else class="adv-reward-list">
        <article v-for="reward in rewards" :key="reward.id" class="adv-reward-card">
          <div class="adv-reward-head">
            <div>
              <h3>{{ reward.title }}</h3>
              <p class="adv-hint">
                ID {{ reward.id }}
                <template v-if="reward.encounterId"> · 遭遇 {{ reward.encounterId }}</template>
                · 创建 {{ formatDateText(reward.createdAt) }}
                <template v-if="reward.settledAt"> · 结算 {{ formatDateText(reward.settledAt) }}</template>
              </p>
            </div>
            <span class="adv-badge" :class="statusClass(reward.status)">{{ statusLabel(reward.status) }}</span>
          </div>
          <p class="adv-reward-summary">{{ rewardSummaryText(reward.rewards) }}</p>
          <p v-if="reward.note" class="adv-hint">{{ reward.note }}</p>

          <div v-if="isOwner && reward.status === 'pending'" class="adv-actions wrap">
            <button type="button" class="adv-btn primary small" :disabled="roomState.busy" @click="openSettle(reward)">
              选择分配并结算
            </button>
            <button
              type="button"
              class="adv-btn ghost small"
              @click="editingRewardId === reward.id ? (editingRewardId = '') : startEdit(reward)"
            >{{ editingRewardId === reward.id ? '收起编辑' : '编辑待处理奖励' }}</button>
            <button type="button" class="adv-btn danger-ghost small" :disabled="roomState.busy" @click="discardReward(reward)">
              作废
            </button>
          </div>

          <form
            v-if="editingRewardId === reward.id"
            class="adv-form adv-inline-panel"
            @submit.prevent="saveEdit(reward)"
          >
            <div class="adv-form-grid two">
              <label class="adv-field">
                <span>标题 *</span>
                <input v-model="editForm.title" class="adv-input" type="text" />
              </label>
              <label class="adv-field">
                <span>说明 note</span>
                <input v-model="editForm.note" class="adv-input" type="text" />
              </label>
            </div>
            <RewardFields v-model="editForm.rewards" label="奖励内容" />
            <div class="adv-actions">
              <button type="submit" class="adv-btn primary small" :disabled="roomState.busy">保存奖励修改</button>
              <button type="button" class="adv-btn ghost small" @click="editingRewardId = ''">取消</button>
            </div>
          </form>

          <div
            v-if="settlingRewardId === reward.id"
            class="adv-inline-panel adv-settle-panel"
          >
            <div class="adv-subpanel-head">
              <b>选择分配并结算</b>
              <button type="button" class="adv-btn ghost small" @click="settlingRewardId = ''">收起结算面板</button>
            </div>
            <div v-if="!characterActors.length" class="adv-state-box">
              房间内没有关联角色卡的角色动态对象，无法结算。请先让玩家把自己的角色卡加入房间。
            </div>
            <template v-else>
              <p class="adv-hint">暂存奖励：{{ rewardSummaryText(reward.rewards) }}</p>
              <p class="adv-hint">
                当前合计：{{ rewardSummaryText(settleTotals) }}
                <span v-if="settleMatches" class="adv-text-ok"> · 与暂存奖励一致 ✓</span>
                <span v-else class="adv-text-danger"> · 暂不一致</span>
              </p>

              <div v-for="(allocation, index) in settleAllocations" :key="index" class="adv-allocation-row">
                <div class="adv-allocation-head">
                  <label class="adv-field">
                    <span>分配对象 {{ index + 1 }}（角色动态对象）</span>
                    <select v-model="allocation.actorId" class="adv-input">
                      <option value="">— 请选择 —</option>
                      <option v-for="actor in characterActors" :key="actor.id" :value="actor.id">
                        {{ actorLabel(actor) }}
                      </option>
                    </select>
                  </label>
                  <div class="adv-actions wrap">
                    <button type="button" class="adv-btn ghost small" @click="fillAllocation(index)">填入全部奖励</button>
                    <button type="button" class="adv-btn ghost small" @click="clearAllocation(index)">清零</button>
                    <button type="button" class="adv-btn danger-ghost small" :disabled="settleAllocations.length <= 1" @click="removeAllocation(index)">移除该项</button>
                  </div>
                </div>
                <RewardFields
                  :model-value="allocation"
                  :label="`${actorName(allocation.actorId)} 的分配`"
                  @update:model-value="Object.assign(allocation, $event)"
                />
              </div>

              <div class="adv-actions wrap">
                <button type="button" class="adv-btn ghost small" @click="addAllocation">+ 添加分配对象</button>
                <button type="button" class="adv-btn primary" :disabled="!canSettle" @click="settleReward">
                  {{ roomState.busy ? '结算中…' : '结算并写回角色卡' }}
                </button>
                <span v-if="settleValidationMessage" class="adv-hint adv-text-warn">{{ settleValidationMessage }}</span>
              </div>
            </template>
          </div>
        </article>
      </div>
    </section>
  </div>
</template>
