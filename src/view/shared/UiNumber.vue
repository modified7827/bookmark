<!-- 统一数字输入：失焦/回车时按 min/max 钳制，空值或非法值回退为原值（替代 naive n-input-number 的行为） -->
<script setup lang="ts">
const props = defineProps<{ modelValue: number; min?: number; max?: number; step?: number }>();
const emit = defineEmits<{ "update:modelValue": [v: number] }>();

const onChange = (e: Event) => {
  const el = e.target as HTMLInputElement;
  let v = Number(el.value);
  if (el.value === "" || !Number.isFinite(v)) v = props.modelValue;
  if (props.min !== undefined) v = Math.max(props.min, v);
  if (props.max !== undefined) v = Math.min(props.max, v);
  el.value = String(v);
  emit("update:modelValue", v);
};
</script>

<template>
  <input type="number" class="ui-input" :value="modelValue" :min="min" :max="max" :step="step" @change="onChange" />
</template>
