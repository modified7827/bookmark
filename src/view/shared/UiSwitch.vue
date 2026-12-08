<!-- 统一开关控件：紧凑滑钮 + 外侧状态文字（跟随开关状态） -->
<script setup lang="ts">
const props = withDefaults(defineProps<{
  modelValue: boolean;
  checkedText?: string;
  uncheckedText?: string;
}>(), { checkedText: "", uncheckedText: "" });
const emit = defineEmits<{ "update:modelValue": [v: boolean] }>();
const toggle = () => emit("update:modelValue", !props.modelValue);
</script>

<template>
  <span class="ui-switch-wrap" @click="toggle">
    <button class="ui-switch" :class="{ on: modelValue }" type="button" role="switch"
      :aria-checked="modelValue" style="pointer-events:none">
      <span class="ui-switch-knob"></span>
    </button>
    <span v-if="checkedText || uncheckedText" class="ui-switch-label">{{ modelValue ? checkedText : uncheckedText }}</span>
  </span>
</template>
