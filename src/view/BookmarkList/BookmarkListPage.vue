<script setup lang="ts">
import BookmarkNavigator from "@/view/BookmarkList/components/BookmarkNavigator.vue";
import BookmarkList from "@/view/BookmarkList/components/BookmarkList.vue";
import BookmarkOrganizer from "@/view/BookmarkList/components/BookmarkOrganizer.vue";
import BookmarkBottom from "@/view/BookmarkList/components/BookmarkBottom.vue";
import DefaultLayout from "@/layout/DefaultLayout.vue";
import { computed, nextTick, onActivated, provide, reactive, ref } from "vue";
import type { Menu } from "../../../types";
import { PROVIDE_CONTEXT_MENU } from "@/util/constants";
import { useAppData } from "@/util/useAppData";
import {
  ClockCircleOutlined,
  CompressOutlined,
  ExpandOutlined,
  HomeOutlined,
  LineChartOutlined,
  SettingOutlined,
  StarOutlined,
} from "@ant-design/icons-vue";
import BookmarkSearch from "@/view/BookmarkList/components/BookmarkSearch.vue";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { useSettingStore } from "@/store/settingStore";
import { createTab, resizeWidthContainer } from "@/util/appUtil";

const router = useRouter();
let { t } = useI18n();
let { clickBookmark, clickLastNode, data, specialTreeNode, isInNavigator, navigatorTo, goOrganizerHome } =
  useAppData();
let settingStore = useSettingStore();

const isOrganizerView = computed(() => data.navigator.length <= 1);

let isFirstActive = true;
onActivated(() => {
  if (isFirstActive) {
    isFirstActive = false;
    return;
  }
  if (data.init) {
    setTimeout(clickLastNode, 150);
  }
});

const toggleWindowSize = () => {
  settingStore.windowSizeMode = settingStore.windowSizeMode === "large" ? "standard" : "large";
  nextTick(() => {
    void resizeWidthContainer();
  });
}

const menu = reactive<Menu[]>([
  {
    name: computed(() => t("organizerHome")),
    icon: HomeOutlined,
    click: () => goOrganizerHome(),
  },
  {
    name: computed(() => t("frequentlyBookmark")),
    disable: computed(() => !settingStore.enableFrequentlyUsedBookmarks),
    icon: LineChartOutlined,
    click: () => {
      if (isInNavigator(specialTreeNode.frequently.id)) {
        navigatorTo(specialTreeNode.frequently)
      } else {
        clickBookmark(specialTreeNode.frequently)
      }
    },
  },
  {
    name: computed(() => t("recentlyBookmark")),
    icon: ClockCircleOutlined,
    click: () => {
       if (isInNavigator(specialTreeNode.recently.id)) {
        navigatorTo(specialTreeNode.recently)
      } else {
        clickBookmark(specialTreeNode.recently)
      }
    },
  },
  {
    name: computed(() => t("setting")),
    icon: SettingOutlined,
    click: () => {
      resizeWidthContainer().then(() => {
        router.push({
          path: "/setting",
        });
      });
    },
  },
  {
    // 全屏整理页宽度跟随视口，尺寸档位无意义，直接隐藏入口
    hidden: computed(() => window.matchMedia("(min-width: 840px)").matches),
    name: computed(() => t(settingStore.windowSizeMode === "large" ? "windowSizeStandard" : "windowSizeLarge")),
    icon: computed(() => settingStore.windowSizeMode === "large" ? CompressOutlined : ExpandOutlined) as any,
    click: toggleWindowSize,
  },
  {
    name: computed(() => t("bookmarkManager")),
    icon: StarOutlined,
    click: () => {
      createTab("chrome://bookmarks");
    },
  },
]);

// 全屏页判定：与底部窗口尺寸按钮同一模式（840px 断点，popup 宽上限 800）
const isFullPageEnv = window.matchMedia("(min-width: 840px)").matches;
// 全屏打开：标签页中展开为宽敞工作台（原 organizer 内逻辑上移，顶栏右端）
const openFullPage = () => {
  createTab(chrome.runtime.getURL("index.html"), true);
};

const contextMenuShow = ref(false);
const menuComp = ref<any>(null);

provide(PROVIDE_CONTEXT_MENU, {
  show: contextMenuShow,
  comp: menuComp,
});
</script>

<template>
  <DefaultLayout>
    <template #top>
      <div class="app-topbar h-full flex items-center">
        <div class="topbar-context">
          <div v-if="isOrganizerView" class="organizer-title-wrap">
            <span class="organizer-title-dot"></span>
            <span class="organizer-title-text">{{ $t("organizerTitle") }}</span>
          </div>
          <template v-else>
            <button class="home-btn" type="button" :title="$t('organizerHome')" @click="goOrganizerHome">
              <HomeOutlined />
              <span class="home-btn-text">{{ $t("organizerHome") }}</span>
            </button>
            <BookmarkNavigator />
          </template>
        </div>
        <div class="topbar-search">
          <BookmarkSearch />
        </div>
        <button v-if="isOrganizerView && !isFullPageEnv" class="organizer-mode-pill fullpage-top-btn" type="button" :title="$t('organizerOpenFullPage')" @click="openFullPage">
          {{ $t("organizerOpenFullPage") }}
        </button>
      </div>
    </template>
    <!--确保初始化完成，否则会读取不到数据导致错误...-->
    <BookmarkOrganizer v-if="data.init && isOrganizerView" />
    <BookmarkList v-else-if="data.init" />
    <template #bottom>
      <BookmarkBottom :menu="menu"></BookmarkBottom>
    </template>
    <component @remove="contextMenuShow = false" v-if="contextMenuShow" :is="menuComp"></component>
  </DefaultLayout>
</template>

<style scoped>
.app-topbar {
  gap: 8px;
  padding: 0 9px;
  box-sizing: border-box;
  font-size: 12px;
}

.topbar-context {
  min-width: 0;
  flex: 0 1 auto;
  display: flex;
  align-items: center;
  overflow: hidden;
}

.topbar-search {
  flex: 1 1 auto;
  max-width: 460px;
  min-width: 150px;
  margin-left: auto;
}

.home-btn {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  height: 25px;
  padding: 0 9px;
  margin-right: 4px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--panel-color);
  color: var(--accent-color);
  font-size: 11px;
  font-weight: 650;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color .16s ease, border-color .16s ease;
}

.home-btn:hover {
  border-color: var(--accent-color);
  background: var(--accent-soft-color);
}

@media (max-width: 600px) {
  .home-btn-text {
    display: none;
  }
}

.organizer-title-wrap {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  font-weight: 750;
}

.organizer-title-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.organizer-title-dot {
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 999px;
  background: var(--accent-color);
  box-shadow: 0 0 0 3px var(--accent-soft-color);
}

.organizer-mode-pill {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  color: var(--accent-color);
  background: var(--accent-soft-color);
  font-size: 11px;
  font-weight: 650;
}
.fullpage-top-btn {
  cursor: pointer;
  border: none;
  font: inherit;
  flex-shrink: 0;
}
.fullpage-top-btn:hover {
  filter: brightness(1.1);
}
</style>
