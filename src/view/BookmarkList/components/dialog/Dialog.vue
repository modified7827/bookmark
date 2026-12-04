<script setup lang="ts">
import {nextTick, onMounted, ref} from "vue";
import {resizeMinHeight} from "@/util/appUtil";

const emit = defineEmits(["close", "open"]);

const show = ref(false);
const close = () => {
  show.value = false;
  emit("close");
}
const open = () => {
  show.value = true;
  emit("open");
  nextTick(() => {
    let element = document.querySelector("#dialog")!;
    resizeMinHeight(element.scrollHeight + 30);
  })
}

defineExpose({
  close,
  open
})
</script>

<template>
  <div class="w-screen break-all h-screen fixed left-0 top-0 flex flex-col justify-center items-center z-50 text-color"
       v-if="show">
    <div class="dialog-mask absolute w-full h-full -z-10" @click="close"></div>
    <div id="dialog" class="dialog-panel w-[90vw] max-w-[22rem] text-center max-h-screen overflow-hidden">
      <slot></slot>
    </div>
  </div>
</template>

<style scoped>
.dialog-mask {
  background: rgb(15 23 42 / 38%);
  backdrop-filter: blur(2px);
}

.dialog-panel {
  border: 1px solid var(--border-color);
  border-radius: 16px;
  background: var(--panel-color);
  box-shadow: 0 24px 64px var(--shadow-color), 0 4px 16px var(--shadow-color);
}
</style>