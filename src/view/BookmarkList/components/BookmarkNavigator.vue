<script setup lang="ts">
import {computed, unref} from "vue";
import {useAppData} from "@/util/useAppData";

let {getLastNode} = useAppData();

// 只展示当前页标题：常用书签/最近添加等特殊视图与目录并非层级关系，
// 多段面包屑会造成误解，导航统一交给 home 按钮。
const currentTitle = computed(() => {
  const node = getLastNode();
  const title = node?.title as any;
  return unref(title) ?? "";
})
</script>

<template>
  <div class="navigator-shell flex items-center whitespace-nowrap overflow-hidden">
    <span class="navigator-current">{{ currentTitle }}</span>
  </div>
</template>

<style scoped>
.navigator-shell {
  gap: 3px;
  padding: 3px 4px;
  box-sizing: border-box;
  font-size: 12px;
  font-weight: 650;
}

.navigator-current {
  max-width: 200px;
  height: 25px;
  padding: 0 9px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--accent-color);
  background: var(--accent-soft-color);
}
</style>