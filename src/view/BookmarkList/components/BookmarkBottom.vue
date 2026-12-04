<script setup lang="ts">
import {type Component, reactive, toRefs, unref} from "vue";
import {CloseOutlined} from '@ant-design/icons-vue';
import type {Menu} from "../../../../types";
import {useAppData} from "@/util/useAppData";

let props = defineProps<{
  menu: Menu[]
}>();

const status = reactive({
  contentShow: false
});
let contentComponent: Component | undefined;

let {selectStatus} = useAppData();

const iconClick = (f: Menu['click']) => {
  if (selectStatus()) return;
  let {contentShow} = toRefs(status);
  let comp = f?.(contentShow);
  if (comp) {
    contentComponent = comp;
  }
}
const close = () => {
  if (!selectStatus()){
    status.contentShow = false
    contentComponent = undefined
  }
}

</script>

<template>
  <div class="bottom-toolbar h-full w-full flex items-stretch">
    <div class="bottom-overlay flex absolute w-full h-full left-0 top-0" v-if="status.contentShow">
      <div class="flex-1 min-w-0">
        <Component :is="contentComponent"></Component>
      </div>
      <div @click="close"
           title="关闭"
           class="bottom-tool flex-none w-8 flex items-center justify-center cursor-pointer">
        <CloseOutlined/>
      </div>
    </div>
    <div
        class="bottom-tool flex-1 flex justify-center items-center cursor-pointer"
        :title="unref(m.name) ?? ''"
        @click="iconClick(m.click)" v-for="(m, i) in menu.filter(item => !unref(item.hidden))" v-show="!m.disable">
      <component :is="m.icon"></component>
    </div>
  </div>
</template>

<style scoped>
.bottom-toolbar {
  padding: 2px 5px;
  box-sizing: border-box;
  gap: 2px;
}

.bottom-overlay {
  z-index: 2;
  padding: 2px 5px 2px 10px;
  box-sizing: border-box;
  background: var(--panel-color);
}

.bottom-tool {
  min-width: 0;
  border-radius: 8px;
  color: var(--muted-text-color);
  transition: background-color .16s ease, color .16s ease, transform .16s ease;
}

.bottom-tool:hover {
  color: var(--accent-color);
  background: var(--accent-soft-color);
}

.bottom-tool:active {
  transform: scale(.96);
}
</style>