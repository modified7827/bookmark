<script setup lang="ts">
  import {computed, onMounted, provide, ref, watch} from "vue";
  import {useRoute, useRouter} from "vue-router";
  import {useI18n} from "vue-i18n";
  import {PROVIDE_LAYOUT_CONTEXT_MENU_FUNCTION_SET} from "@/util/constants";
  import {useSettingStore} from "@/store/settingStore";
  import {messageStatus, showMessage} from "@/util/useMessage";
  import {listRecycleBin, recycleBinVersion} from "@/util/recycleBin";

  // 管理家族页签：死链/重复/回收站三个子页的顶条渲染 Tab 切换。
  // 首页不在其列——首页顶条已被标题/搜索占满，且头部自带三个入口按钮，实质已是导航枢纽
  const route = useRoute();
  const navRouter = useRouter();
  const {t: navT} = useI18n();
  const NAV_TABS = [
    {path: "/", key: "organizerHome"},
    {path: "/deadlinks", key: "deadLinkEntry"},
    {path: "/duplicates", key: "dupEntry"},
    {path: "/recyclebin", key: "recycleBinEntry"}
  ];
  const showNavTabs = computed(() => NAV_TABS.some(tab => tab.path !== "/" && tab.path === route.path));
  const navTo = (path: string) => {
    if (route.path !== path) navRouter.push(path);
  };
  // 回收站页签带数量徽标：监听版本号刷新（写入即变），空仓不显示数字，>99 折叠
  const binCount = ref(0);
  const refreshBinCount = async () => {
    binCount.value = (await listRecycleBin()).length;
  };
  watch(recycleBinVersion, refreshBinCount);
  onMounted(refreshBinCount);
  const navTabLabel = (tab: {path: string, key: string}) => {
    if (tab.path !== "/recyclebin" || !binCount.value) return navT(tab.key);
    return `${navT(tab.key)}(${binCount.value > 99 ? "99+" : binCount.value})`;
  };

  // 消息 toast 渲染模块级单例状态（见 useMessage.ts 的方向性教训）；
  // popMessage 保留 expose 兼容设置页的 layout ref 直调
  const status = messageStatus;
  const popMessage = showMessage;
  provide(PROVIDE_LAYOUT_CONTEXT_MENU_FUNCTION_SET, (fn: any) => {
    contextMenuFun.value = fn;
  });

  defineExpose({
    popMessage
  })
  let settingStore = useSettingStore();
  let contextMenuFun: any = ref(() => {
  });

</script>

<template>
  <div id="widthContainer"
       class="overflow-hidden"
       :class="[settingStore.enableAnimation ? 'transition-all' : '']" @contextmenu="contextMenuFun($event)">
    <div id="widthContent" class="pt-8 pb-8 text-color w-full">
      <div class="app-shell-bar fixed border-b top-0 z-20 h-8 w-full">
        <div
            v-if="status.messageShow"
            class="app-shell-message absolute left-0 top-0 w-full min-h-full flex items-center justify-center">
          <div class="p-1 font-bold whitespace-normal break-all text-center">
            {{ status.message }}
          </div>
        </div>
        <nav v-if="showNavTabs" class="shell-nav-tabs">
          <button v-for="tab in NAV_TABS" :key="tab.path" type="button"
                  class="shell-nav-tab" :class="{active: route.path === tab.path}"
                  @click="navTo(tab.path)">{{ navTabLabel(tab) }}</button>
        </nav>
        <slot name="top"></slot>
      </div>
      <div class="w-full">
        <slot></slot>
      </div>
      <div class="app-shell-bar app-shell-bottom fixed bottom-0 h-8 z-10 w-full border-t">
        <slot name="bottom"></slot>
      </div>
    </div>
  </div>
</template>

<style scoped>
.shell-nav-tabs {
  position: absolute;
  left: 50%;
  top: 0;
  transform: translateX(-50%);
  height: 100%;
  display: flex;
  align-items: center;
  gap: 2px;
}
.shell-nav-tab {
  border: none;
  background: transparent;
  padding: 2px 10px;
  font-size: 11px;
  line-height: 18px;
  border-radius: 6px;
  color: var(--muted-text-color);
  cursor: pointer;
  white-space: nowrap;
}
.shell-nav-tab:hover {
  background: rgb(148 163 184 / 15%);
  color: var(--text-color);
}
.shell-nav-tab.active {
  background: rgb(24 160 88 / 14%);
  color: #18a058;
  font-weight: 600;
}

#widthContainer,
#widthContent {
  background: var(--bg-color);
}

.app-shell-bar {
  background: var(--panel-color);
  border-color: var(--border-color);
  box-shadow: 0 1px 3px var(--shadow-color);
}

.app-shell-bottom {
  box-shadow: 0 -1px 3px var(--shadow-color);
}

.app-shell-message {
  background: var(--accent-soft-color);
  color: var(--accent-color);
}
</style>