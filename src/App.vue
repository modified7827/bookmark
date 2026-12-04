<template>
  <n-config-provider :theme="theme" :locale="naiveLocale" :theme-overrides="themeOverrides">
    <ConfirmDialog>
      <router-view v-slot="{ Component }">
        <transition name="fade" mode="out-in">
          <keep-alive>
            <component :is="Component" />
          </keep-alive>
        </transition>
      </router-view>
    </ConfirmDialog>
  </n-config-provider>
</template>


<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 150ms ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
<script setup lang="ts">
import ConfirmDialog from "@/view/BookmarkList/components/dialog/ConfirmDialog.vue";
import { NConfigProvider } from "naive-ui";
import { computed, reactive } from "vue";
import { setAllBookmark, useAppData } from "@/util/useAppData";
import { useNaiveUI } from "@/util/useNaiveUI";
import { i18n } from "@/i18n/i18n";
import { multipleSelectListener } from "@/util/mutipleSelectEvent";
import { useWindowKeyEvent } from "@/util/useWindowKeyEvent";

let { themeOverrides, theme, naiveLocale } = useNaiveUI();
let { data, clickLastNode } = useAppData();
// 注册多选事件
useWindowKeyEvent().addListener(multipleSelectListener())

// 填充导航根目录
data.navigator.push(reactive({
  id: "0",
  title: computed(() => i18n.global.t("rootTitle"))
}));
data.init = true;


// 获取最新数据
chrome.bookmarks.getTree().then(all => {
  setAllBookmark(all)
  // 获取最新数据
  clickLastNode()
})
</script>