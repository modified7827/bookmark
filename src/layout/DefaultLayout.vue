<script setup lang="ts">
  import {provide, reactive, ref} from "vue";
  import {PROVIDE_LAYOUT_CONTEXT_MENU_FUNCTION_SET, PROVIDE_USE_MESSAGE_KEY} from "@/util/constants";
  import {useSettingStore} from "@/store/settingStore";

  const status = reactive({
    message: "",
    messageShow: false
  })


  let messageCount = 0;
  const popMessage = (msg: string) => {
    ++messageCount;
    status.message = msg;
    status.messageShow = true;
    setTimeout(() => {
      --messageCount;
      if (messageCount <= 0) {
        status.messageShow = false
      }
    }, 1200)
  }
  provide(PROVIDE_USE_MESSAGE_KEY, popMessage);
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