<script setup lang="ts">
// 全局回收站页：所有删除（手动/死链）的归宿。恢复按原始路径重建文件夹放回
import DefaultLayout from "@/layout/DefaultLayout.vue";
import ManageNav from "@/view/shared/ManageNav.vue";
import { computed, ref, watch} from "vue";
import { useI18n } from "vue-i18n";
import { useMessage } from "@/util/useMessage";
import { useConfirmDialog } from "@/view/BookmarkList/components/dialog/useDialog";
import {
  clearRecycleBin,
  listRecycleBin,
  purgeExpiredRecycleBin,
  recycleBinVersion,
  removeFromRecycleBin,
  restoreFromRecycleBin,
  type RecycleBinEntry
} from "@/util/recycleBin";

const { t, locale } = useI18n();
const message = useMessage();
const dialog = useConfirmDialog();

// ==================== 数据 ====================
const entries = ref<RecycleBinEntry[]>([]);
const loadBin = async () => {
  entries.value = await listRecycleBin();
};
// 版本号监听才是真响应式——裸调用 .value 无依赖跟踪（历史 bug：
// 重复页清理后跳转过来，写入若晚于挂载完成，列表永远停在空态）
watch(recycleBinVersion, loadBin);
loadBin();

// 来源筛选：全部 / 手动删除 / 死链删除
const sourceFilter = ref<"all" | "manual" | "deadlink" | "ai" | "duplicate">("all");
const visibleEntries = computed(() => {
  if (sourceFilter.value === "all") return entries.value;
  return entries.value.filter(e => (e.source ?? "manual") === sourceFilter.value);
});

// ==================== 手动清理（N 天前加入的） ====================
// 预设 1/7/15/30 天 + 自定义，默认 30 天。无自动过期，用户主动执行
const cleanupPresets = [1, 7, 15, 30];
const cleanupDays = ref<number | "custom">(30);
const customDays = ref(45);
const effectiveDays = computed(() => cleanupDays.value === "custom" ? Math.max(1, Math.floor(customDays.value) || 1) : cleanupDays.value);

const runCleanup = () => {
  const days = effectiveDays.value;
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const count = entries.value.filter(e => e.deletedAt < cutoff).length;
  if (!count) {
    message(t("recycleBinCleanupNone"));
    return;
  }
  dialog.create({
    type: "warning",
    title: t("recycleBinCleanupConfirmTitle"),
    content: () => t("recycleBinCleanupConfirm", { num: count, days }),
    async onOk() {
      const removed = await purgeExpiredRecycleBin(days);
      await loadBin();
      message(t("recycleBinCleanupDone", { num: removed }));
    }
  });
};

// ==================== 多选与批量 ====================
// 全选语义跟随当前来源筛选：选中的是"看得见的"那批，粒度直觉且有用
const checkedIds = ref<Set<string>>(new Set());

const toggleCheck = (binId: string) => {
  if (checkedIds.value.has(binId)) {
    checkedIds.value.delete(binId);
  } else {
    checkedIds.value.add(binId);
  }
  checkedIds.value = new Set(checkedIds.value);
};

const allVisibleChecked = computed(() =>
  visibleEntries.value.length > 0 && visibleEntries.value.every(e => checkedIds.value.has(e.binId))
);

const toggleCheckAll = () => {
  if (allVisibleChecked.value) {
    checkedIds.value = new Set();
  } else {
    checkedIds.value = new Set(visibleEntries.value.map(e => e.binId));
  }
};

const checkedBinIds = computed(() => visibleEntries.value.filter(e => checkedIds.value.has(e.binId)).map(e => e.binId));

const restoreSelected = async () => {
  const ids = checkedBinIds.value;
  if (!ids.length) return;
  const n = await restoreFromRecycleBin(ids);
  checkedIds.value = new Set();
  await loadBin();
  message(t("deadLinkRestored", { num: n }));
};

const purgeSelected = () => {
  const ids = checkedBinIds.value;
  if (!ids.length) return;
  dialog.create({
    type: "warning",
    title: t("deadLinkPurgeConfirmTitle"),
    content: () => t("deadLinkPurgeConfirm", { num: ids.length }),
    async onOk() {
      await removeFromRecycleBin(ids);
      checkedIds.value = new Set();
      await loadBin();
      message(t("deletedSuccessfully"));
    }
  });
};

// ==================== 行操作 ====================
const restoreOne = async (binIds: string[]) => {
  const n = await restoreFromRecycleBin(binIds);
  await loadBin();
  message(t("deadLinkRestored", { num: n }));
};

const purgeOne = (binIds: string[]) => {
  dialog.create({
    type: "warning",
    title: t("deadLinkPurgeConfirmTitle"),
    content: () => t("deadLinkPurgeConfirm", { num: binIds.length }),
    async onOk() {
      await removeFromRecycleBin(binIds);
      await loadBin();
      message(t("deletedSuccessfully"));
    }
  });
};

const purgeAll = () => {
  if (!entries.value.length) return;
  dialog.create({
    type: "warning",
    title: t("deadLinkPurgeConfirmTitle"),
    content: () => t("deadLinkPurgeAllConfirm", { num: entries.value.length }),
    async onOk() {
      await clearRecycleBin();
      await loadBin();
      message(t("deletedSuccessfully"));
    }
  });
};

const openEntry = (url: string) => {
  chrome.tabs.create({ url, active: true });
};

const binPathText = (e: RecycleBinEntry) => e.pathTitles.join(" / ");

const faviconURL = (url: string) => {
  const u = new URL(chrome.runtime.getURL("/_favicon/"));
  u.searchParams.set("pageUrl", url);
  u.searchParams.set("size", "32");
  return u.toString();
};

const fmtTime = (ts: number) => {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// 相对时间：只展示一个最大单位（分钟<60 → 小时<24 → 天<30 → 月<12 → 年），Intl 自带中英本地化
const relativeTime = (ts: number) => {
  const diff = Date.now() - ts;
  if (diff < 60 * 1000) return t("recycleBinJustNow");
  const rtf = new Intl.RelativeTimeFormat(locale.value, { numeric: "always" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 365 * 24 * 60 * 60 * 1000],
    ["month", 30 * 24 * 60 * 60 * 1000],
    ["day", 24 * 60 * 60 * 1000],
    ["hour", 60 * 60 * 1000],
    ["minute", 60 * 1000]
  ];
  for (const [unit, ms] of units) {
    if (diff >= ms) return rtf.format(-Math.floor(diff / ms), unit);
  }
  return t("recycleBinJustNow");
};

</script>

<template>
  <DefaultLayout>
    <template #top>
      <div class="shell-page-title">
        <span class="title-dot"></span>
        <span>{{ $t("recycleBinTitle", { num: entries.length }) }}</span>
      </div>
    </template>
    <div class="recyclebin-page">
      <div class="page-navrow">
        <div class="navrow-left">
          <template v-if="entries.length">
          <button class="filter-chip" :class="{ active: sourceFilter === 'all' }" type="button" @click="sourceFilter = 'all'">
            {{ $t("recycleBinFilterAll") }}（{{ entries.length }}）
          </button>
          <button class="filter-chip" :class="{ active: sourceFilter === 'manual' }" type="button" @click="sourceFilter = 'manual'">
            {{ $t("recycleBinSourceManual") }}（{{ entries.filter(e => (e.source ?? 'manual') === 'manual').length }}）
          </button>
          <button class="filter-chip" :class="{ active: sourceFilter === 'deadlink' }" type="button" @click="sourceFilter = 'deadlink'">
            {{ $t("recycleBinSourceDeadlink") }}（{{ entries.filter(e => e.source === 'deadlink').length }}）
          </button>
          <button class="filter-chip" :class="{ active: sourceFilter === 'duplicate' }" type="button" @click="sourceFilter = 'duplicate'">
            {{ $t("recycleBinSourceDuplicate") }}（{{ entries.filter(e => e.source === 'duplicate').length }}）
          </button>
          <button class="filter-chip" :class="{ active: sourceFilter === 'ai' }" type="button" @click="sourceFilter = 'ai'">
            {{ $t("recycleBinSourceAI") }}（{{ entries.filter(e => e.source === 'ai').length }}）
          </button>
          </template>
        </div>
        <ManageNav />
      </div>
      <header class="bin-head-block">
        <p class="bin-desc">{{ $t("recycleBinDesc") }}</p>
        <p v-if="entries.length" class="bin-warning">{{ $t("recycleBinDataLossWarning") }}</p>

        <!-- 手动清理：预设 1/7/15/30 天 + 自定义，默认 30 天。无自动过期 -->
        <div v-if="entries.length" class="bin-toolbar">
          <span class="cleanup-label">{{ $t("recycleBinCleanupLabel") }}</span>
          <select class="cleanup-select" v-model="cleanupDays">
            <option v-for="d in cleanupPresets" :key="d" :value="d">{{ $t("recycleBinCleanupDaysOption", { num: d }) }}</option>
            <option value="custom">{{ $t("recycleBinCleanupCustom") }}</option>
          </select>
          <input v-if="cleanupDays === 'custom'" class="cleanup-input" type="number" min="1" max="3650" v-model.number="customDays" />
          <span v-if="cleanupDays === 'custom'" class="cleanup-unit">{{ $t("recycleBinCleanupDaysUnit") }}</span>
          <button class="mini-btn danger" type="button" @click="runCleanup">{{ $t("recycleBinCleanupRun") }}</button>
          <span class="toolbar-spacer"></span>
          <button class="mini-btn danger" type="button" @click="purgeAll">{{ $t("deadLinkBinPurgeAll") }}</button>
        </div>

      </header>

      <div v-if="entries.length" class="bin-batchbar">
        <button class="mini-btn ghost" type="button" @click="toggleCheckAll">
          {{ allVisibleChecked ? $t("deadLinkUncheckAll") : $t("deadLinkCheckAll") }}
        </button>
        <template v-if="checkedBinIds.length">
          <button class="mini-btn restore" type="button" @click="restoreSelected">
            {{ $t("recycleBinRestoreSelected", { num: checkedBinIds.length }) }}
          </button>
          <button class="mini-btn danger" type="button" @click="purgeSelected">
            {{ $t("recycleBinPurgeSelected", { num: checkedBinIds.length }) }}
          </button>
        </template>
        <span v-else class="batchbar-tip">{{ $t("recycleBinSelectTip") }}</span>
      </div>

      <div class="bin-list">
        <div v-for="e in visibleEntries" :key="e.binId" class="bin-row" :class="{ checked: checkedIds.has(e.binId) }">
          <label class="row-check" @click.stop>
            <input type="checkbox" :checked="checkedIds.has(e.binId)" @change="toggleCheck(e.binId)" />
          </label>
          <img class="row-favicon" loading="lazy" :src="faviconURL(e.url)" alt="" />
          <div class="row-main">
            <div class="row-title" :title="e.title">{{ e.title }}</div>
            <div class="row-url" :title="e.url">{{ $t("deadLinkBinOrigin") }}: {{ binPathText(e) }}</div>
          </div>
          <span v-if="e.source === 'ai'" class="source-chip ai-src">{{ $t("recycleBinSourceAI") }}</span>
          <span v-if="e.source === 'deadlink'" class="source-chip deadlink">{{ $t("recycleBinSourceDeadlink") }}<template v-if="e.reason">·{{ e.reason }}</template></span>
          <span v-if="e.source === 'duplicate'" class="source-chip duplicate-src">{{ $t("recycleBinSourceDuplicate") }}</span>
          <span v-else class="source-chip manual">{{ $t("recycleBinSourceManual") }}</span>
          <span class="row-time">{{ fmtTime(e.deletedAt) }} · {{ relativeTime(e.deletedAt) }}</span>
          <div class="row-actions">
            <button class="mini-btn" type="button" @click="openEntry(e.url)">{{ $t("deadLinkOpen") }}</button>
            <button class="mini-btn restore" type="button" @click="restoreOne([e.binId])">{{ $t("deadLinkRestore") }}</button>
            <button class="mini-btn danger" type="button" @click="purgeOne([e.binId])">{{ $t("deadLinkPurge") }}</button>
          </div>
        </div>
        <div v-if="entries.length && !visibleEntries.length" class="bin-empty">{{ $t("deadLinkNoMatch") }}</div>
        <div v-if="!entries.length" class="bin-empty-state">
          <div class="empty-title">{{ $t("recycleBinEmpty") }}</div>
          <div class="empty-sub">{{ $t("recycleBinEmptySub") }}</div>
        </div>
      </div>
    </div>
  </DefaultLayout>
</template>

<style scoped>
.recyclebin-page {
  /* 通栏两行式头部：页根全宽，padding 对齐首页 organizer-shell 的 8px/10px 规格 */
  padding: 8px 10px 40px;
}
.recyclebin-page > *:not(.page-navrow) {
  /* 内容列居中（navrow 除外——它要通栏与首页 row2 对齐） */
  max-width: 860px;
  margin-left: auto;
  margin-right: auto;
}
.bin-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.bin-page-title {
  font-size: 16px;
  font-weight: 700;
}
.bin-desc {
  margin: 6px 0 0;
  font-size: 11px;
  color: var(--muted-text-color);
}
.bin-warning {
  margin: 8px 0 0;
  padding: 6px 10px;
  font-size: 11px;
  line-height: 1.5;
  color: #b45309;
  background: rgb(217 119 6 / 10%);
  border: 1px solid rgb(217 119 6 / 35%);
  border-radius: 7px;
}
.dark .bin-warning {
  color: #fbbf24;
  background: rgb(217 119 6 / 15%);
}
.bin-toolbar {
  margin-top: 10px;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.cleanup-label {
  font-size: 11px;
  color: var(--muted-text-color);
}
.cleanup-select,
.cleanup-input {
  border: 1px solid rgb(203 213 225);
  border-radius: 5px;
  padding: 2px 5px;
  font-size: 11px;
  background: transparent;
  color: inherit;
}
.cleanup-input {
  width: 56px;
}
.cleanup-unit {
  font-size: 11px;
  color: var(--muted-text-color);
}
.toolbar-spacer {
  flex: 1;
}
.dark .cleanup-select,
.dark .cleanup-input {
  border-color: #555;
}
.bin-filters {
  margin-top: 8px;
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.filter-chip {
  border: 1px solid rgb(203 213 225);
  background: transparent;
  color: inherit;
  border-radius: 7px;
  padding: 2px 9px;
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
}
.filter-chip:hover {
  background: var(--panel-soft-color);
}
.filter-chip.active {
  border-color: var(--accent-color);
  color: var(--accent-color);
}
.dark .filter-chip {
  border-color: #555;
}
.bin-list {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
/* 行容器对齐卡片语言：panel 底、细边框、圆角 */
.bin-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--panel-color);
}
.bin-row:hover {
  background: var(--panel-hover-color);
}
.row-favicon {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}
.row-main {
  flex: 1;
  min-width: 0;
}
.row-title {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.row-url {
  font-size: 10px;
  color: var(--muted-text-color);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.source-chip {
  flex-shrink: 0;
  font-size: 10px;
  border-radius: 5px;
  padding: 0 5px;
  border: 1px solid;
}
.source-chip.manual {
  color: var(--muted-text-color);
  border-color: rgb(148 163 184 / 50%);
}
.source-chip.ai-src {
  color: #7c3aed;
  border-color: rgb(124 58 237 / 40%);
}
.source-chip.deadlink {
  color: #d03050;
  border-color: rgb(208 48 80 / 40%);
}
.source-chip.duplicate-src {
  color: #d97706;
  border-color: rgb(217 119 6 / 40%);
}
.row-time {
  font-size: 10px;
  color: var(--muted-text-color);
  flex-shrink: 0;
}
.row-actions {
  display: flex;
  gap: 4px;
  flex-shrink: 0;
}
.mini-btn {
  border: 1px solid rgb(203 213 225);
  background: transparent;
  color: inherit;
  border-radius: 6px;
  padding: 1px 7px;
  font-size: 10px;
  cursor: pointer;
  white-space: nowrap;
}
.mini-btn:hover {
  background: var(--panel-soft-color);
}
.mini-btn.danger {
  color: #d03050;
  border-color: rgb(208 48 80 / 40%);
}
.mini-btn.restore {
  color: var(--accent-color);
  border-color: var(--accent-color);
}
.dark .mini-btn {
  border-color: #555;
}
.bin-empty {
  padding: 22px 0;
  text-align: center;
  font-size: 12px;
  color: var(--muted-text-color);
}
.bin-empty-state {
  padding: 70px 0 80px;
  text-align: center;
}
.empty-title {
  font-size: 15px;
  font-weight: 600;
  opacity: .55;
}
.empty-sub {
  margin-top: 8px;
  font-size: 12px;
  opacity: .4;
}
.bin-batchbar {
  margin-top: 10px;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding: 6px 0;
  border-top: 1px solid rgb(148 163 184 / 20%);
}
.batchbar-tip {
  font-size: 11px;
  color: var(--muted-text-color);
  opacity: .7;
}
.row-check {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  cursor: pointer;
}
.row-check input {
  cursor: pointer;
  accent-color: #18a058;
}
.bin-row.checked {
  background: rgb(24 160 88 / 6%);
}
</style>
