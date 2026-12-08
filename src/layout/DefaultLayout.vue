<script setup lang="ts">
  import {nextTick, provide, ref, watch} from "vue";
  import {PROVIDE_LAYOUT_CONTEXT_MENU_FUNCTION_SET} from "@/util/constants";
  import {useSettingStore} from "@/store/settingStore";
  import {messageStatus, showMessage} from "@/util/useMessage";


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

  // toast 定位策略：首页时精确覆盖搜索输入框区域（用户整理/拖拽操作与打字互斥，
  // 输入框是标题行唯一可复用的区域）；无搜索框的子页退化为标题行右侧浮条。
  const toastStyle = ref<Record<string, string>>({});
  watch(() => status.messageShow, async (showing) => {
    if (!showing) {
      return;
    }
    await nextTick();
    const searchBox = document.querySelector<HTMLElement>(".quick-search-box");
    if (searchBox) {
      const rect = searchBox.getBoundingClientRect();
      toastStyle.value = {
        left: rect.left + "px",
        top: rect.top + "px",
        width: rect.width + "px",
        height: rect.height + "px"
      };
    } else {
      toastStyle.value = {};
    }
  });

</script>

<template>
  <div id="widthContainer"
       class="overflow-hidden"
       :class="[settingStore.enableAnimation ? 'transition-all' : '']" @contextmenu="contextMenuFun($event)">
    <div id="widthContent" class="pt-8 text-color w-full" :class="{ 'pb-8': $slots.bottom }">
      <div class="app-shell-bar fixed border-b top-0 z-20 h-8 w-full">
        <div
            v-if="status.messageShow"
            class="app-shell-message flex items-center justify-center" :class="{ 'fallback-pos': !toastStyle.left }" :style="toastStyle">
          <div class="font-bold whitespace-normal break-all text-center">
            {{ status.message }}
          </div>
        </div>
        <slot name="top"></slot>
      </div>
      <div class="w-full">
        <slot></slot>
      </div>
      <div v-if="$slots.bottom" class="app-shell-bar app-shell-bottom fixed bottom-0 h-8 z-10 w-full border-t">
        <slot name="bottom"></slot>
      </div>
    </div>
  </div>
</template>

<style scoped>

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

/* toast 复用搜索输入框区域：js 测量输入框矩形后精确覆盖（fixed 定位）；
   无搜索框时 fallback 到标题行右侧。全程不遮标题、不遮第二行与内容区 */
.app-shell-message {
  position: fixed;
  z-index: 30;
  padding: 0 10px;
  border-radius: 7px;
  /* 背景须接近不透明：alpha 过低时输入框占位符会透出来，显得残破 */
  background: color-mix(in srgb, var(--accent-color) 14%, var(--panel-color));
  color: var(--accent-color);
  box-shadow: 0 1px 6px var(--shadow-color);
  font-size: 12px;
  line-height: 1.5;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* fixed 定位相对视口而非标题栏：标题行固定在视口顶部 0-32px，
   直接用视口坐标 4px+24px 对齐标题行内 */
.app-shell-message.fallback-pos {
  right: 8px;
  top: 4px;
  max-width: min(60%, 380px);
  height: 24px;
  line-height: 24px;
}
</style>