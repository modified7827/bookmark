<template>
  <div class="text-left">
    <template v-for="n in values">
      <div class="mb-2 last:mb-0 flex items-center gap-2">
        <span class="font-bold input-prefix-label">{{ n.name }}</span>
        <input v-model="n.value.value" class="ui-input flex-1" type="text" :placeholder="n.placeholder" />
      </div>
    </template>
  </div>
</template>

<script lang="ts" setup>
import type {Ref} from "vue";

export type InputContentValueType = {
  value: Ref<string>,
  name: string,
  placeholder?: string,
}

defineProps<{
  values: InputContentValueType[]
}>();
</script>