<!-- 统一开关控件：替代 naive-ui n-switch，支持轨道内状态文字 -->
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
  <button class="ui-switch" :class="{ on: modelValue, 'has-text': checkedText || uncheckedText }"
    type="button" role="switch" :aria-checked="modelValue" @click="toggle">
    <span class="ui-switch-text">{{ modelValue ? checkedText : uncheckedText }}</span>
    <span class="ui-switch-knob"></span>
  </button>
</template>
