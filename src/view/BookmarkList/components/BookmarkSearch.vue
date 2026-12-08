<script setup lang="ts">
import { useAppData } from "@/util/useAppData";
import { nextTick, onActivated, onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";

let { data, closeSearch, onSearch, searchNow, clickBookmark } = useAppData();
let { t } = useI18n();
const searchInput = ref<HTMLInputElement>();

const focusSearch = () => {
  nextTick(() => searchInput.value?.focus());
}

onUnmounted(() => {
  closeSearch()
})

onMounted(focusSearch)
onActivated(focusSearch)

const clearSearch = () => {
  data.search = '';
  closeSearch();
  focusSearch();
}

const scrollActiveIntoView = () => {
  nextTick(() => {
    document.querySelector(".bookmark-list-row.search-keyboard-active")?.scrollIntoView({ block: "nearest" });
  });
}

const moveActiveResult = async (step: number) => {
  if (!data.search.trim()) {
    return;
  }
  // 结果未渲染时才补一次立即搜索；已有结果时同步移动索引，避免连续按键的异步竞争
  if (!data.bookmarkTree.length) {
    await searchNow();
  }
  const total = data.bookmarkTree.length;
  if (!total) {
    return;
  }
  const current = Math.min(Math.max(data.searchActiveIndex, 0), total - 1);
  data.searchActiveIndex = (current + step + total) % total;
  scrollActiveIntoView();
}

const openActiveResult = async () => {
  if (!data.search.trim()) {
    return;
  }
  await searchNow();
  const active = data.bookmarkTree[data.searchActiveIndex]
    ?? data.bookmarkTree.find(node => node.url)
    ?? data.bookmarkTree[0];
  if (active) {
    void clickBookmark(active);
  }
}

const onKeydown = (event: KeyboardEvent) => {
  if (event.key === "Escape") {
    event.preventDefault();
    clearSearch();
    return;
  }
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    void moveActiveResult(event.key === "ArrowDown" ? 1 : -1);
    return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    void openActiveResult();
  }
}
</script>

<template>
  <div class="quick-search-box">
    <input id="search" ref="searchInput" v-model="data.search"
           @input="onSearch"
           @keydown="onKeydown"
           :placeholder="t('quickSearchPlaceholder')"
           :disabled="data.selectNodes.length > 0"
           class="ui-input search-input w-full" type="text">
    <button v-if="data.search" type="button" class="ui-icon-btn clear-search" :title="t('clearSearch')"
            :aria-label="t('clearSearch')" @mousedown.prevent @click="clearSearch">×</button>
  </div>
</template>

<style scoped>
.quick-search-box {
  position: relative;
  width: 100%;
  height: 24px;
}

.search-input { height: 24px; padding-right: 25px; }



.clear-search { position: absolute; top: 3px; right: 3px; }

</style>
