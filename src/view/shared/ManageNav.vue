<script setup lang="ts">
// 管理家族导航按钮簇：首页两行式头部右侧的同款切换器。
// 全部入口常显，当前页以选中态呈现；回收站带数量徽标。
// 弹窗与全屏共用同一路由，原地切换即可（不新开标签）
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { listRecycleBin, recycleBinVersion } from "@/util/recycleBin";
import { capCount } from "@/util/appUtil";
import { useSettingStore } from "@/store/settingStore";

const { t } = useI18n();
const settingStore = useSettingStore();
const route = useRoute();
const router = useRouter();

// 回收站徽标：监听写入版本号实时刷新
const binCount = ref(0);
const refreshBinCount = async () => {
  binCount.value = (await listRecycleBin()).length;
};
watch(recycleBinVersion, refreshBinCount);
onMounted(refreshBinCount);

const items = computed(() => {
  const all = [
    { path: "/deadlinks", label: t("deadLinkEntry") },
    { path: "/duplicates", label: t("dupEntry") },
    {
      path: "/recyclebin",
      label: binCount.value && settingStore.showRecycleBinBadge
        ? `${t("recycleBinEntry")}(${capCount(binCount.value)})`
        : t("recycleBinEntry")
    }
  ];
  // 全部展示：当前页以选中态呈现（点击本就是空操作），
  // 用户能看到完整的导航结构而非缺一颗
  return all;
});

const go = (path: string) => {
  if (route.path !== path) router.push(path);
};
</script>

<template>
  <div class="manage-nav">
    <button v-for="it in items" :key="it.path" class="ui-btn" :class="{ active: it.path === route.path }" type="button" @click="go(it.path)">
      {{ it.label }}
    </button>
  </div>
</template>

<style scoped>
.manage-nav {
  display: flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
}
/* 与首页 organizer-reset 按钮同一族：描边/圆角/字号/高度 */
</style>
