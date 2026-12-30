<script setup>
import { computed } from 'vue';
import { cloneReward, toInteger } from '../js/room-utils.js';

const props = defineProps({
  modelValue: { type: Object, default: () => ({ dStory: 0, score: 0, xp: 0, items: [] }) },
  disabled: { type: Boolean, default: false },
  label: { type: String, default: '奖励内容' },
});
const emit = defineEmits(['update:modelValue']);

const reward = computed(() => cloneReward(props.modelValue));

function patch(next) {
  emit('update:modelValue', { ...reward.value, ...next });
}

function setNumber(key, raw) {
  patch({ [key]: Math.max(0, toInteger(raw, 0)) });
}

function setItemText(index, value) {
  const items = reward.value.items.map((item, i) => (i === index ? { ...item, itemId: value } : item));
  patch({ items });
}

function setItemQty(index, raw) {
  const items = reward.value.items.map((item, i) => (
    i === index ? { ...item, qty: Math.max(1, toInteger(raw, 1)) } : item
  ));
  patch({ items });
}

function addItem() {
  patch({ items: [...reward.value.items, { itemId: '', qty: 1 }] });
}

function removeItem(index) {
  patch({ items: reward.value.items.filter((_, i) => i !== index) });
}
</script>

<template>
  <fieldset class="adv-reward-fields" :disabled="disabled">
    <legend>{{ label }}</legend>
    <div class="adv-form-grid five">
      <label class="adv-field">
        <span>D 级支线 dStory</span>
        <input class="adv-input" type="number" min="0" step="1" :value="reward.dStory" @change="setNumber('dStory', $event.target.value)" />
      </label>
      <label class="adv-field">
        <span>C 级支线 cStory</span>
        <input class="adv-input" type="number" min="0" step="1" :value="reward.cStory" @change="setNumber('cStory', $event.target.value)" />
      </label>
      <label class="adv-field">
        <span>B 级支线 bStory</span>
        <input class="adv-input" type="number" min="0" step="1" :value="reward.bStory" @change="setNumber('bStory', $event.target.value)" />
      </label>
      <label class="adv-field">
        <span>A 级支线 aStory</span>
        <input class="adv-input" type="number" min="0" step="1" :value="reward.aStory" @change="setNumber('aStory', $event.target.value)" />
      </label>
      <label class="adv-field">
        <span>S 级支线 sStory</span>
        <input class="adv-input" type="number" min="0" step="1" :value="reward.sStory" @change="setNumber('sStory', $event.target.value)" />
      </label>
    </div>
    <div class="adv-form-grid two">
      <label class="adv-field">
        <span>积分 score</span>
        <input
          class="adv-input"
          type="number"
          min="0"
          step="1"
          :value="reward.score"
          @change="setNumber('score', $event.target.value)"
        />
      </label>
      <label class="adv-field">
        <span>经验 xp</span>
        <input
          class="adv-input"
          type="number"
          min="0"
          step="1"
          :value="reward.xp"
          @change="setNumber('xp', $event.target.value)"
        />
      </label>
    </div>

    <div class="adv-reward-items">
      <div class="adv-reward-items-head">
        <span>物品奖励（itemId / 数量）</span>
        <button type="button" class="adv-btn ghost small" :disabled="disabled" @click="addItem">+ 添加物品</button>
      </div>
      <p v-if="!reward.items.length" class="adv-hint">暂未添加物品奖励。</p>
      <div v-for="(item, index) in reward.items" :key="index" class="adv-reward-item-row">
        <input
          class="adv-input"
          type="text"
          placeholder="物品 ID，例如 origin-minor-healing-potion"
          :value="item.itemId"
          :disabled="disabled"
          @input="setItemText(index, $event.target.value)"
        />
        <input
          class="adv-input adv-qty-input"
          type="number"
          min="1"
          step="1"
          :value="item.qty"
          :disabled="disabled"
          @change="setItemQty(index, $event.target.value)"
        />
        <button type="button" class="adv-btn danger-ghost small" :disabled="disabled" @click="removeItem(index)">
          移除
        </button>
      </div>
    </div>
  </fieldset>
</template>
