<script setup lang="ts">
  import {provide, ref} from "vue";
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

</script>

<template>
  <div id="widthContainer"
       class="overflow-hidden"
       :class="[settingStore.enableAnimation ? 'transition-all' : '']" @contextmenu="contextMenuFun($event)">
    <div id="widthContent" class="pt-8 text-color w-full" :class="{ 'pb-8': $slots.bottom }">
      <div class="app-shell-bar fixed border-b top-0 z-20 h-8 w-full">
        <div
            v-if="status.messageShow"
            class="app-shell-message absolute left-0 top-0 w-full min-h-full flex items-center justify-center">
          <div class="p-1 font-bold whitespace-normal break-all text-center">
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

.app-shell-message {
  background: var(--accent-soft-color);
  color: var(--accent-color);
}
</style>