<script setup lang="ts">
// 管理家族导航按钮簇：首页两行式头部右侧的同款切换器。
// 当前页自身按钮隐去；回收站带数量徽标；子页第四颗为"回到书签页"。
// 子页本身只在完整标签页中打开，路由原地切换即可（不新开标签）
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { listRecycleBin, recycleBinVersion } from "@/util/recycleBin";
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
        ? `${t("recycleBinEntry")}(${binCount.value > 99 ? "99+" : binCount.value})`
        : t("recycleBinEntry")
    }
  ];
  // 当前页自身按钮隐去——身在其中的页签没有点击意义
  return all.filter(it => it.path !== route.path);
});

const go = (path: string) => {
  if (route.path !== path) router.push(path);
};
const goHome = () => {
  if (route.path !== "/") router.push("/");
};
</script>

<template>
  <div class="manage-nav">
    <button v-for="it in items" :key="it.path" class="manage-nav-btn" type="button" @click="go(it.path)">
      {{ it.label }}
    </button>
    <button v-if="route.path !== '/'" class="manage-nav-btn home-back" type="button" @click="goHome">
      {{ $t("deadLinkBackHome") }}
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
.manage-nav-btn {
  height: 23px;
  padding: 0 9px;
  border: 1px solid rgb(203 213 225);
  border-radius: 7px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 11px;
  white-space: nowrap;
}
.manage-nav-btn:hover {
  background: var(--panel-hover-color);
}
.dark .manage-nav-btn {
  border-color: #555;
}
.manage-nav-btn.home-back {
  color: var(--accent-color);
  border-color: var(--accent-color);
}
</style>
