<script setup lang="ts">
import Dialog from "@/view/BookmarkList/components/dialog/Dialog.vue";
import {NButton} from "naive-ui";
import {computed, provide, ref, nextTick, onUnmounted} from "vue";
import {InfoCircleOutlined, WarningOutlined} from "@ant-design/icons-vue";
import {PROVIDE_CONFIRM_DIALOG} from "@/util/constants";
import type {ConfirmDialogOptions} from "../../../../../types";
import {useI18n} from "vue-i18n";
import {useSettingStore} from "@/store/settingStore";

let props = defineProps<ConfirmDialogOptions>();
const dialog = ref<InstanceType<typeof Dialog>>();
let iconMap = {
  info: InfoCircleOutlined,
  warning: WarningOutlined,
  default: null
}
const titleIcon = computed(() => iconMap[props.type || "default"]);
provide(PROVIDE_CONFIRM_DIALOG, {
  props,
  close: () => {
    dialog.value?.close();
  },
  open: () => {
    dialog.value?.open();
  }
});

let {t} = useI18n();
const settingStore = useSettingStore();
// 危险操作（type=warning）确认键红色；Windows 惯例确定在左，macOS 确定在右
const isDanger = computed(() => props.type === "warning");

const handleKeyDown = (e: KeyboardEvent) => {
  // 危险（warning）对话框禁用回车确认：不可逆操作必须显式点击红钮
  if (e.key === "Enter" && props.type !== "warning") {
    e.preventDefault();
    props.onOk?.();
    dialog.value?.close();
  }
}

const onOpen = () => {
  window.addEventListener("keydown", handleKeyDown);
  nextTick(() => {
    const input = document.querySelector("#dialog input") as HTMLInputElement | null;
    if (input) {
      input.focus();
      input.select();
    }
  });
}

const onClose = () => {
  window.removeEventListener("keydown", handleKeyDown);
}

onUnmounted(() => {
  window.removeEventListener("keydown", handleKeyDown);
});
</script>

<template>
  <Dialog ref="dialog" @open="onOpen" @close="onClose">
    <div class="dialog-title pt-3 pb-1 px-3 font-bold text-[1.05em]">
      <component :is="titleIcon" class="dialog-title-icon" :class="[
          type === 'warning' ? 'text-red-600' : ''
      ]"></component>
      <span>{{ title }}</span>
    </div>
    <div class="dialog-content pb-3 pt-2 px-3">
      <component :is="content"></component>
    </div>
    <div class="dialog-footer border-t p-2" :class="['layout-' + (settingStore.dialogLayout || 'win')]">
      <n-button v-if="!hiddenCancel" size="small" class="btn-cancel" @click="dialog!.close">{{ t("cancel") }}</n-button>
      <n-button size="small" class="btn-confirm" :type="isDanger ? 'error' : undefined" :ghost="!isDanger"
                @click="onOk?.(), dialog!.close()">{{ t("confirm") }}</n-button>
    </div>
  </Dialog>
  <slot></slot>
</template>

<style scoped>
.dialog-title {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}

.dialog-title-icon {
  color: var(--accent-color);
}

.dialog-content {
  color: var(--muted-text-color);
  font-size: 13px;
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  border-color: var(--border-color) !important;
  background: var(--panel-soft-color);
  border-radius: 0 0 15px 15px;
}

/* Windows 惯例：确定在左取消在右；macOS 惯例相反（DOM 顺序即 mac 序） */
.layout-win .btn-confirm {
  order: 1;
}

.layout-win .btn-cancel {
  order: 2;
}

.layout-mac .btn-cancel {
  order: 1;
}

.layout-mac .btn-confirm {
  order: 2;
}
</style>