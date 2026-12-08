<!-- 全站统一页面框架：第二行（左信息/右操作）+ 带边框内容容器。首页与所有管理页共用，禁止各页自造 -->
<script setup lang="ts">
import { ref } from "vue";
import ManageNav from "@/view/shared/ManageNav.vue";

defineOptions({ inheritAttrs: false });
defineProps<{ bottom?: boolean }>();
const scroller = ref<HTMLElement>();
defineExpose({ scroller });
</script>

<template>
  <section class="page-shell" :class="{ 'has-bottom': bottom }">
    <div class="page-status">
      <div class="page-stats"><slot name="stats"></slot></div>
      <div class="page-actions"><slot name="actions"><ManageNav /></slot></div>
    </div>
    <div ref="scroller" class="page-scroller vertical-scroll-container" v-bind="$attrs"><slot></slot></div>
    <slot name="overlay"></slot>
  </section>
</template>
