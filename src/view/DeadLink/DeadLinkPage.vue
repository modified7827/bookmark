<script setup lang="ts">
import DefaultLayout from "@/layout/DefaultLayout.vue";
import { computed, inject, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import { PROVIDE_USE_MESSAGE_KEY } from "@/util/constants";
import { allBookmark, updateAllBookmark } from "@/util/useAppData";
import {
  cancelScan,
  deadLinkVersion,
  dismissDeadMark,
  ensureHostPermission,
  getDeadLinkResults,
  removeDeadEntries,
  scanState,
  startScan,
  type DeadLinkStatus
} from "@/util/deadLinkScan";
import { useConfirmDialog } from "@/view/BookmarkList/components/dialog/useDialog";
import { addToRecycleBin, clearRecycleBin, listRecycleBin, purgeExpiredRecycleBin, recycleBinVersion, removeFromRecycleBin, restoreFromRecycleBin, type RecycleBinEntry } from "@/util/recycleBin";
import { useSettingStore } from "@/store/settingStore";

const { t } = useI18n();
const router = useRouter();
const message = inject(PROVIDE_USE_MESSAGE_KEY) as (msg: string) => void;
const dialog = useConfirmDialog();

// ==================== 数据 ====================
// deadLinkVersion 触发重算：扫描进度实时反映在列表里
const results = computed(() => {
  deadLinkVersion.value;
  return getDeadLinkResults();
});

const entries = computed(() => Object.entries(results.value).map(([id, entry]) => ({ id, ...entry })));

const filter = ref<"all" | DeadLinkStatus>("all");
const keyword = ref("");
const checkedIds = ref<Set<string>>(new Set());

const statusCounts = computed(() => {
  const counts: Record<string, number> = { all: 0, dead: 0, suspect: 0, protected: 0, ok: 0 };
  for (const e of entries.value) {
    counts.all++;
    counts[e.status]++;
  }
  return counts;
});

// 列表默认只展示问题项（ok 不展示）；dismissed 的仍可见但置灰，方便复核
const visibleEntries = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return entries.value.filter(e => {
    if (filter.value === "all") {
      if (e.status === "ok") return false;
    } else if (e.status !== filter.value) {
      return false;
    }
    if (kw) {
      const haystack = `${e.title} ${e.url} ${e.httpStatus ?? ""}`.toLowerCase();
      if (!haystack.includes(kw)) return false;
    }
    return true;
  }).sort((a, b) => {
    // 确认失效排最前，其次疑似，最后无法判断；同级按检测时间倒序
    const order: Record<string, number> = { dead: 0, suspect: 1, protected: 2, ok: 3 };
    return (order[a.status] - order[b.status]) || (b.checkedAt - a.checkedAt);
  });
});

const allVisibleChecked = computed(() =>
  visibleEntries.value.length > 0 && visibleEntries.value.every(e => checkedIds.value.has(e.id))
);

// ==================== 扫描 ====================
const permissionDenied = ref(false);

const collectTargets = () => Object.values(allBookmark)
  .filter(node => node.url && /^https?:\/\//.test(node.url))
  .map(node => ({ id: node.id, url: node.url!, title: node.title }));

const beginScan = async (force = false) => {
  const granted = await ensureHostPermission();
  if (!granted) {
    permissionDenied.value = true;
    return;
  }
  permissionDenied.value = false;
  if (!Object.keys(allBookmark).length) await updateAllBookmark();
  startScan(collectTargets(), force);
};

const progressPercent = computed(() => scanState.total ? Math.round(scanState.done / scanState.total * 100) : 0);

// ==================== 行操作 ====================
const openEntry = (url: string) => {
  chrome.tabs.create({ url, active: true });
};

const dismissEntry = (id: string) => {
  dismissDeadMark(id);
  checkedIds.value.delete(id);
};

const deleteEntries = (ids: string[]) => {
  // 只有 404/410 是确认失效推荐删除；其余状态（慢/防护/需登录）可能只是误伤，确认时加重提示
  const deadCount = ids.filter(id => results.value[id]?.status === "dead").length;
  const nonDead = ids.length - deadCount;
  const contentText = nonDead > 0
    ? t("deadLinkDeleteConfirmMixed", { num: ids.length, dead: deadCount, other: nonDead })
    : t("deadLinkDeleteConfirm", { num: ids.length });
  dialog.create({
    type: "warning",
    title: t("deadLinkDeleteConfirmTitle"),
    content: () => contentText,
    async onOk() {
      try {
        // 先按原始路径存档入回收站，再从书签树删除——浏览器原生 UI 不可见，随时可恢复
        if (!Object.keys(allBookmark).length) await updateAllBookmark();
        const nodes = ids.map(id => allBookmark[id]).filter(Boolean);
        // 检测记录里兜底（书签树刷新滞后拿不到节点时至少保留标题/网址）
        const missing = ids.filter(id => !allBookmark[id]).map(id => ({
          id, title: results.value[id]?.title ?? "", url: results.value[id]?.url
        } as any));
        await addToRecycleBin([...nodes, ...missing]);
        for (const id of ids) {
          await chrome.bookmarks.remove(id);
        }
        removeDeadEntries(ids);
        ids.forEach(id => checkedIds.value.delete(id));
        await loadBin();
        message(t("deadLinkMovedToBin", { num: ids.length }));
      } catch (e) {
        message(t("deleteFailed"));
      }
    }
  });
};

const toggleCheck = (id: string) => {
  if (checkedIds.value.has(id)) {
    checkedIds.value.delete(id);
  } else {
    checkedIds.value.add(id);
  }
  checkedIds.value = new Set(checkedIds.value);
};

const toggleCheckAll = () => {
  if (allVisibleChecked.value) {
    checkedIds.value = new Set();
  } else {
    checkedIds.value = new Set(visibleEntries.value.map(e => e.id));
  }
};

const checkedInVisible = computed(() => visibleEntries.value.filter(e => checkedIds.value.has(e.id)));

// ==================== 展示辅助 ====================
const statusChipText = (e: { status: DeadLinkStatus; httpStatus?: number; error?: string }) => {
  if (e.httpStatus) return String(e.httpStatus);
  if (e.error === "timeout") return t("deadLinkTimeout");
  if (e.error === "redirect-loop") return t("deadLinkRedirectLoop");
  return t("deadLinkUnreachable");
};

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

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

// ==================== 回收站 ====================
const binEntries = ref<RecycleBinEntry[]>([]);
const binExpanded = ref(true);
const settingStore = useSettingStore();
const loadBin = async () => {
  if (settingStore.recycleBinAutoPurge) {
    await purgeExpiredRecycleBin(settingStore.recycleBinPurgeDays || 30);
  }
  binEntries.value = await listRecycleBin();
};
// 扫描操作影响回收站展示（删除后即时刷新），初始也加载
loadBin();
recycleBinVersion.value; // 建立依赖追踪入口（模块级 ref 直接生效）

const restoreBin = async (binIds: string[]) => {
  const n = await restoreFromRecycleBin(binIds);
  await loadBin();
  message(t("deadLinkRestored", { num: n }));
};

const purgeBin = async (binIds: string[]) => {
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

const purgeAllBin = async () => {
  if (!binEntries.value.length) return;
  dialog.create({
    type: "warning",
    title: t("deadLinkPurgeConfirmTitle"),
    content: () => t("deadLinkPurgeAllConfirm", { num: binEntries.value.length }),
    async onOk() {
      await clearRecycleBin();
      await loadBin();
      message(t("deletedSuccessfully"));
    }
  });
};

const binPathText = (e: RecycleBinEntry) => e.pathTitles.join(" / ");

const goHome = () => router.push("/");
</script>

<template>
  <DefaultLayout>
    <div class="deadlink-page">
      <header class="deadlink-head">
        <div class="deadlink-title-row">
          <span class="deadlink-title">{{ $t("deadLinkTitle") }}</span>
          <button class="dead-btn ghost" type="button" @click="goHome">{{ $t("deadLinkBackHome") }}</button>
        </div>
        <p class="deadlink-desc">{{ $t("deadLinkDesc") }}</p>
        <div class="deadlink-actions">
          <button v-if="!scanState.running" class="dead-btn primary" type="button" @click="beginScan(false)">
            {{ entries.length ? $t("deadLinkContinueScan") : $t("deadLinkStartScan") }}
          </button>
          <button v-if="!scanState.running && entries.length" class="dead-btn" type="button" @click="beginScan(true)">
            {{ $t("deadLinkForceRescan") }}
          </button>
          <button v-if="scanState.running" class="dead-btn danger" type="button" @click="cancelScan">
            {{ $t("deadLinkCancelScan") }}
          </button>
        </div>
        <p v-if="permissionDenied" class="deadlink-warning">{{ $t("deadLinkPermissionDenied") }}</p>
        <p v-if="scanState.abortReason === 'network'" class="deadlink-warning">{{ $t("deadLinkNetworkDown") }}</p>

        <div v-if="scanState.running || scanState.finished" class="deadlink-progress">
          <div class="progress-track">
            <div class="progress-fill" :style="{ width: progressPercent + '%' }"></div>
          </div>
          <span class="progress-text">
            {{ scanState.done }}/{{ scanState.total }}
            <template v-if="scanState.skipped">（{{ $t("deadLinkSkipped", { num: scanState.skipped }) }}）</template>
          </span>
          <span class="progress-stats">
            <em class="st-dead">{{ scanState.dead }}</em> / <em class="st-suspect">{{ scanState.suspect }}</em> / <em class="st-protected">{{ scanState.protected }}</em> / <em class="st-ok">{{ scanState.ok }}</em>
          </span>
        </div>
      </header>

      <div v-if="entries.length" class="deadlink-toolbar">
        <div class="filter-chips">
          <button v-for="f in (['all', 'dead', 'suspect', 'protected'] as const)" :key="f" type="button"
            class="chip" :class="{ active: filter === f }" @click="filter = f">
            {{ $t("deadLinkFilter_" + f) }} {{ statusCounts[f] }}
          </button>
        </div>
        <input v-model="keyword" class="deadlink-search" type="text" :placeholder="$t('deadLinkSearchPlaceholder')" />
      </div>

      <div v-if="entries.length" class="deadlink-tipbar">
        {{ $t("deadLinkNewbieGuide") }}
      </div>

      <div v-if="visibleEntries.length" class="deadlink-batchbar">
        <button class="dead-btn ghost" type="button" @click="toggleCheckAll">
          {{ allVisibleChecked ? $t("deadLinkUncheckAll") : $t("deadLinkCheckAll") }}
        </button>
        <button v-if="checkedInVisible.length" class="dead-btn danger" type="button"
          @click="deleteEntries(checkedInVisible.map(e => e.id))">
          {{ $t("deadLinkBatchDelete", { num: checkedInVisible.length }) }}
        </button>
      </div>

      <div class="deadlink-list">
        <div v-for="e in visibleEntries" :key="e.id" class="dead-row" :class="{ checked: checkedIds.has(e.id), dismissed: e.dismissed }">
          <span class="row-check" :class="{ on: checkedIds.has(e.id) }" @click="toggleCheck(e.id)">{{ checkedIds.has(e.id) ? "✓" : "" }}</span>
          <img class="row-favicon" loading="lazy" :src="faviconURL(e.url)" alt="" />
          <div class="row-main">
            <div class="row-title" :title="e.title">{{ e.title }}</div>
            <div class="row-url" :title="e.url">{{ hostOf(e.url) }}</div>
          </div>
          <span class="status-chip" :class="'chip-' + e.status" :title="$t('deadLinkStatusTip_' + e.status)">{{ statusChipText(e) }}</span>
          <span v-if="e.dismissed" class="dismissed-tag">{{ $t("deadLinkDismissedTag") }}</span>
          <span class="row-time">{{ fmtTime(e.checkedAt) }}</span>
          <div class="row-actions">
            <button class="mini-btn" type="button" @click="openEntry(e.url)">{{ $t("deadLinkOpen") }}</button>
            <button v-if="!e.dismissed" class="mini-btn" type="button" @click="dismissEntry(e.id)">{{ $t("deadLinkDismiss") }}</button>
            <button class="mini-btn danger" type="button" @click="deleteEntries([e.id])">{{ $t("deadLinkDelete") }}</button>
          </div>
        </div>
        <div v-if="entries.length && !visibleEntries.length" class="deadlink-empty">{{ $t("deadLinkNoMatch") }}</div>
        <div v-if="!entries.length && scanState.finished" class="deadlink-empty">{{ $t("deadLinkAllHealthy") }}</div>
      </div>

      <section v-if="binEntries.length" class="recycle-bin">
        <header class="bin-head" @click="binExpanded = !binExpanded">
          <span class="bin-title">{{ $t("deadLinkBinTitle", { num: binEntries.length }) }}</span>
          <span class="bin-actions" @click.stop>
            <label class="bin-auto-purge">
              <input type="checkbox" v-model="settingStore.recycleBinAutoPurge" @change="loadBin" />
              {{ $t("deadLinkBinAutoPurge") }}
              <template v-if="settingStore.recycleBinAutoPurge">
                <input class="bin-days-input" type="number" min="1" max="365" v-model.number="settingStore.recycleBinPurgeDays" @change="loadBin" />
                {{ $t("deadLinkBinPurgeDaysUnit") }}
              </template>
            </label>
            <button class="mini-btn danger" type="button" @click="purgeAllBin">{{ $t("deadLinkBinPurgeAll") }}</button>
          </span>
          <span class="bin-fold">{{ binExpanded ? "▾" : "▸" }}</span>
        </header>
        <div v-show="binExpanded" class="bin-list">
          <div v-for="e in binEntries" :key="e.binId" class="dead-row bin-row">
            <img class="row-favicon" loading="lazy" :src="faviconURL(e.url)" alt="" />
            <div class="row-main">
              <div class="row-title" :title="e.title">{{ e.title }}</div>
              <div class="row-url" :title="e.url">{{ $t("deadLinkBinOrigin") }}: {{ binPathText(e) }}</div>
            </div>
            <span class="row-time">{{ fmtTime(e.deletedAt) }}</span>
            <div class="row-actions">
              <button class="mini-btn" type="button" @click="openEntry(e.url)">{{ $t("deadLinkOpen") }}</button>
              <button class="mini-btn restore" type="button" @click="restoreBin([e.binId])">{{ $t("deadLinkRestore") }}</button>
              <button class="mini-btn danger" type="button" @click="purgeBin([e.binId])">{{ $t("deadLinkPurge") }}</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  </DefaultLayout>
</template>

<style scoped>
.deadlink-page {
  max-width: 860px;
  margin: 0 auto;
  padding: 12px 16px 40px;
}
.deadlink-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.deadlink-title {
  font-size: 16px;
  font-weight: 700;
}
.deadlink-desc {
  margin: 6px 0 10px;
  font-size: 11px;
  color: var(--muted-text-color);
  line-height: 1.6;
}
.deadlink-actions {
  display: flex;
  gap: 6px;
}
/* 按钮体系对齐 organizer-reset：11px 小字、7px 圆角、透明底、 Slate 边框 */
.dead-btn {
  border: 1px solid rgb(203 213 225);
  border-radius: 7px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 11px;
  height: 23px;
  padding: 0 10px;
  white-space: nowrap;
}
.dead-btn:hover {
  background: var(--panel-hover-color);
}
.dead-btn.primary {
  background: var(--accent-color);
  border-color: var(--accent-color);
  color: #fff;
}
.dead-btn.danger {
  color: #d03050;
  border-color: rgb(208 48 80 / 45%);
}
.dead-btn.ghost {
  border-color: transparent;
}
.dark .dead-btn {
  border-color: #555;
}
.dark .dead-btn.primary {
  border-color: var(--accent-color);
}
.dark .dead-btn.ghost {
  border-color: transparent;
}
.dark .dead-btn.danger {
  border-color: rgb(208 48 80 / 45%);
}
.deadlink-warning {
  margin: 8px 0 0;
  font-size: 11px;
  color: #d03050;
}
.deadlink-progress {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
}
.progress-track {
  flex: 1;
  height: 5px;
  border-radius: 3px;
  background: var(--panel-soft-color);
  overflow: hidden;
}
.progress-fill {
  height: 100%;
  background: var(--accent-color);
  transition: width .3s;
}
.progress-text,
.progress-stats {
  font-size: 11px;
  white-space: nowrap;
  color: var(--muted-text-color);
}
.progress-stats em {
  font-style: normal;
  font-weight: 700;
}
.st-dead { color: #d03050; }
.st-suspect { color: #f0a020; }
.st-protected { color: #2080f0; }
.st-ok { color: var(--accent-color); }

.deadlink-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 14px;
  flex-wrap: wrap;
}
.filter-chips {
  display: flex;
  gap: 5px;
}
.chip {
  border: 1px solid rgb(203 213 225);
  background: transparent;
  color: inherit;
  border-radius: 20px;
  padding: 2px 10px;
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
}
.chip:hover {
  background: var(--panel-hover-color);
}
.chip.active {
  background: var(--accent-color);
  border-color: var(--accent-color);
  color: #fff;
}
.dark .chip {
  border-color: #555;
}
.dark .chip.active {
  border-color: var(--accent-color);
}
.deadlink-search {
  flex: 1;
  min-width: 150px;
  border: 1px solid rgb(203 213 225);
  border-radius: 7px;
  padding: 4px 10px;
  font-size: 11px;
  background: transparent;
  color: inherit;
  height: 23px;
  box-sizing: border-box;
}
.dark .deadlink-search {
  border-color: #555;
}
.deadlink-batchbar {
  display: flex;
  gap: 6px;
  margin-top: 8px;
}
.deadlink-list {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
/* 行容器对齐卡片语言：panel 底、细边框、圆角 */
.dead-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--panel-color);
}
.dead-row:hover {
  background: var(--panel-hover-color);
}
.dead-row.checked {
  border-color: var(--accent-color);
}
.dead-row.dismissed {
  opacity: .55;
}
.row-check {
  width: 15px;
  height: 15px;
  border: 1px solid rgb(203 213 225);
  border-radius: 50%;
  flex-shrink: 0;
  cursor: pointer;
  font-size: 10px;
  line-height: 14px;
  text-align: center;
  color: #fff;
}
.dark .row-check {
  border-color: #555;
}
.row-check.on {
  background: var(--accent-color);
  border-color: var(--accent-color);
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
}
.status-chip {
  flex-shrink: 0;
  font-size: 10px;
  font-weight: 700;
  border-radius: 4px;
  padding: 1px 6px;
}
.chip-dead { background: rgb(208 48 80 / 12%); color: #d03050; }
.chip-suspect { background: rgb(240 160 32 / 15%); color: #f0a020; }
.chip-protected { background: rgb(32 128 240 / 12%); color: #2080f0; }
.dismissed-tag,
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
.dark .mini-btn {
  border-color: #555;
}
.dark .mini-btn.danger {
  border-color: rgb(208 48 80 / 40%);
}
.deadlink-empty {
  padding: 40px 0;
  text-align: center;
  font-size: 12px;
  color: var(--muted-text-color);
}

/* 小白提醒条：醒目但不刺眼 */
.deadlink-tipbar {
  margin-top: 8px;
  padding: 6px 10px;
  border-radius: 7px;
  background: var(--accent-soft-color);
  color: var(--accent-color);
  font-size: 11px;
  line-height: 1.6;
}

/* 回收站区块 */
.recycle-bin {
  margin-top: 22px;
  border-top: 1px solid var(--border-color);
  padding-top: 10px;
}
.bin-head {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  user-select: none;
}
.bin-title {
  font-size: 13px;
  font-weight: 700;
  flex: 1;
}
.bin-fold {
  color: var(--muted-text-color);
  font-size: 12px;
}
.bin-list {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.bin-row {
  opacity: .85;
}
.mini-btn.restore {
  color: var(--accent-color);
  border-color: var(--accent-color);
}
.bin-auto-purge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--muted-text-color);
  cursor: pointer;
  margin-right: 4px;
}
.bin-days-input {
  width: 44px;
  border: 1px solid rgb(203 213 225);
  border-radius: 5px;
  padding: 1px 4px;
  font-size: 11px;
  background: transparent;
  color: inherit;
}
.dark .bin-days-input {
  border-color: #555;
}
</style>
