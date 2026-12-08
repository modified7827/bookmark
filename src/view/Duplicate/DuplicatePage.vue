<script setup lang="ts">
import DefaultLayout from "@/layout/DefaultLayout.vue";
import ManageNav from "@/view/shared/ManageNav.vue";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useMessage } from "@/util/useMessage";
import { allBookmark, updateAllBookmark } from "@/util/useAppData";
import { collectDuplicateGroups, collectSuspectGroups, type DuplicateGroup } from "@/util/duplicateScan";
import { useConfirmDialog } from "@/view/BookmarkList/components/dialog/useDialog";
import { addToRecycleBin } from "@/util/recycleBin";

const { t } = useI18n();
const message = useMessage();
const dialog = useConfirmDialog();

// ==================== 数据 ====================
// 手动触发扫描（与死链检测同款交互）：进页不自动跑，点击"开始检测"才分析
// 清理后直接更新本地结果状态，不重扫——即时反馈诚实可靠；
// 若浏览器同步把已删书签复活，用户重新检测即可看到真实树状态
const groups = ref<DuplicateGroup[]>([]);
const suspectGroups = ref<DuplicateGroup[]>([]);
const loading = ref(false);
const scanned = ref(false);

const analyze = async () => {
  loading.value = true;
  // 每次扫描强制刷新缓存——手动触发即要求看到书签树的真实当下
  await updateAllBookmark();
  groups.value = collectDuplicateGroups(Object.values(allBookmark));
  // 疑似组：精确组已命中的规范化 key 不再重复出现在疑似区
  const confirmedKeys = new Set(groups.value.map(g => g.key));
  suspectGroups.value = collectSuspectGroups(Object.values(allBookmark), confirmedKeys);
  // 默认保留每组最早收藏者（items 已按 dateAdded 升序，第一个即最早）
  const keep: Record<string, string> = {};
  for (const g of groups.value) keep[g.key] = g.items[0].id;
  for (const g of suspectGroups.value) keep[g.key] = g.items[0].id;
  keepMap.value = keep;
  dismissedKeys.value = new Set();
  loading.value = false;
  scanned.value = true;
};

const startScan = () => {
  if (loading.value) return;
  analyze();
};

// ==================== 保留选择 ====================
// 每组选一个"正主"保留，其余进回收站；忽略组不参与清理
const keepMap = ref<Record<string, string>>({});
const dismissedKeys = ref<Set<string>>(new Set());

const activeGroups = computed(() =>
  [...groups.value, ...suspectGroups.value].filter(g => !dismissedKeys.value.has(g.key))
);

// 待清理 = 活跃组的非保留项
const pendingIds = computed(() => {
  const ids: string[] = [];
  for (const g of activeGroups.value) {
    for (const item of g.items) {
      if (item.id !== keepMap.value[g.key]) ids.push(item.id);
    }
  }
  return ids;
});

const redundantTotal = computed(() =>
  [...groups.value, ...suspectGroups.value].reduce((sum, g) => sum + g.items.length - 1, 0)
);

const setKeep = (key: string, id: string) => {
  keepMap.value = { ...keepMap.value, [key]: id };
};

const dismissGroup = (key: string) => {
  dismissedKeys.value.add(key);
  dismissedKeys.value = new Set(dismissedKeys.value);
};

const restoreGroup = (key: string) => {
  dismissedKeys.value.delete(key);
  dismissedKeys.value = new Set(dismissedKeys.value);
};

// ==================== 行操作 ====================
const openEntry = (url: string) => {
  chrome.tabs.create({ url, active: true });
};

const faviconURL = (url: string) => {
  const u = new URL(chrome.runtime.getURL("/_favicon/"));
  u.searchParams.set("pageUrl", url);
  u.searchParams.set("size", "32");
  return u.toString();
};

const fmtDate = (ts?: number) => {
  if (!ts) return "";
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// ==================== 批量清理 ====================
const cleanPending = () => {
  const ids = pendingIds.value;
  if (!ids.length) return;
  dialog.create({
    title: t("dupCleanConfirmTitle"),
    content: () => t("dupCleanConfirm", { num: ids.length }),
    async onOk() {
      try {
        if (!Object.keys(allBookmark).length) await updateAllBookmark();
        const nodes = ids.map(id => allBookmark[id]).filter(Boolean);
        await addToRecycleBin(nodes, "duplicate");
        for (const id of ids) {
          await chrome.bookmarks.remove(id);
        }
        message(t("dupMovedToBin", { num: ids.length }));
        // 本地状态直接剔除已清理条目：即时反馈，不依赖重新读树
        // 被清的都是各组非保留项——活跃组塌缩到 1 条后整组消失，忽略组原样保留
        const cleanedSet = new Set(ids);
        const prune = (list: DuplicateGroup[]) =>
          list
            .map(g => ({ ...g, items: g.items.filter(it => !cleanedSet.has(it.id)) }))
            .filter(g => g.items.length >= 2);
        groups.value = prune(groups.value);
        suspectGroups.value = prune(suspectGroups.value);
      } catch (e) {
        message(t("deleteFailed"));
      }
    }
  });
};

</script>

<template>
  <DefaultLayout>
    <template #top>
      <div class="shell-page-title">
        <span class="title-dot"></span>
        <span>{{ $t("dupTitle") }}</span>
      </div>
    </template>
    <div class="dup-page">
      <div class="page-navrow">
        <div class="navrow-left">
          <template v-if="scanned && !loading && groups.length">
            <span class="pill-chip">{{ $t("dupStatsGroups", { num: groups.length }) }}</span>
            <span class="pill-chip">{{ $t("dupStatsRedundant", { num: redundantTotal }) }}</span>
            <span v-if="suspectGroups.length" class="pill-chip">{{ $t("dupSuspectCount", { num: suspectGroups.length }) }}</span>
          </template>
        </div>
        <ManageNav />
      </div>
      <header class="dup-head">
        <p class="dup-desc">{{ $t("dupDesc") }}</p>
      </header>

      <div v-if="scanned && !loading && groups.length" class="dup-batchbar">
        <button class="dup-btn danger" type="button" :disabled="!pendingIds.length" @click="cleanPending">
          {{ $t("dupCleanButton", { num: pendingIds.length }) }}
        </button>
        <span class="dup-tip">{{ $t("dupTip") }}</span>
        <span class="dup-bar-spacer"></span>
        <button class="dup-btn ghost" type="button" @click="startScan">{{ $t("dupRescan") }}</button>
      </div>

      <div v-if="!scanned" class="dup-idle">
        <p class="dup-idle-tip">{{ $t("dupIdleTip") }}</p>
        <button class="dup-btn primary big" type="button" @click="startScan">{{ $t("deadLinkStartScan") }}</button>
      </div>
      <div v-else-if="loading" class="dup-empty">{{ $t("dupAnalyzing") }}</div>
      <div v-else-if="!groups.length && !suspectGroups.length" class="dup-empty">
        {{ $t("dupEmpty") }}
        <button class="dup-btn ghost small dup-empty-rescan" type="button" @click="startScan">{{ $t("dupRescan") }}</button>
      </div>

      <div v-for="g in scanned ? groups : []" :key="g.key" class="dup-group" :class="{ dismissed: dismissedKeys.has(g.key) }">
        <div class="dup-group-head">
          <img class="dup-favicon" :src="faviconURL(g.items[0].url)" alt="" />
          <span class="dup-group-url" :title="g.key">{{ g.key.split("/")[0] }}</span>
          <span class="dup-group-count">{{ $t("dupGroupCount", { num: g.items.length }) }}</span>
          <button v-if="!dismissedKeys.has(g.key)" class="dup-btn ghost small" type="button" @click="dismissGroup(g.key)">
            {{ $t("dupDismiss") }}
          </button>
          <button v-else class="dup-btn ghost small" type="button" @click="restoreGroup(g.key)">
            {{ $t("dupRestore") }}
          </button>
        </div>
        <div v-for="item in g.items" :key="item.id" class="dup-row"
             :class="{ keeper: keepMap[g.key] === item.id, redundant: keepMap[g.key] !== item.id && !dismissedKeys.has(g.key) }">
          <button class="dup-keep-radio" type="button" :title="$t('dupKeepThis')" @click="setKeep(g.key, item.id)">
            <span class="radio-dot" :class="{ on: keepMap[g.key] === item.id }"></span>
          </button>
          <span v-if="keepMap[g.key] === item.id" class="dup-keep-chip">{{ $t("dupKeep") }}</span>
          <span class="dup-row-main">
            <span class="dup-row-title" @click="openEntry(item.url)">{{ item.title || item.url }}</span>
            <span class="dup-row-url" :title="item.url">{{ item.url }}</span>
          </span>
          <span class="dup-row-path">{{ item.pathText }}</span>
          <span class="dup-row-date">{{ fmtDate(item.dateAdded) }}</span>
        </div>
      </div>
      <template v-if="scanned && !loading && suspectGroups.length">
        <div class="dup-suspect-head">
          <span class="dup-suspect-title">{{ $t("dupSuspectTitle") }}</span>
          <span class="dup-suspect-desc">{{ $t("dupSuspectDesc") }}</span>
        </div>
        <div v-for="g in suspectGroups" :key="g.key" class="dup-group suspect" :class="{ dismissed: dismissedKeys.has(g.key) }">
          <div class="dup-group-head">
            <img class="dup-favicon" :src="faviconURL(g.items[0].url)" alt="" />
            <span class="dup-group-url" :title="g.key">{{ g.key.split("/")[0] }}</span>
            <span class="dup-group-count">{{ $t("dupGroupCount", { num: g.items.length }) }}</span>
            <button v-if="!dismissedKeys.has(g.key)" class="dup-btn ghost small" type="button" @click="dismissGroup(g.key)">
              {{ $t("dupDismiss") }}
            </button>
            <button v-else class="dup-btn ghost small" type="button" @click="restoreGroup(g.key)">
              {{ $t("dupRestore") }}
            </button>
          </div>
          <div v-for="item in g.items" :key="item.id" class="dup-row"
               :class="{ keeper: keepMap[g.key] === item.id, redundant: keepMap[g.key] !== item.id && !dismissedKeys.has(g.key) }">
            <button class="dup-keep-radio" type="button" :title="$t('dupKeepThis')" @click="setKeep(g.key, item.id)">
              <span class="radio-dot" :class="{ on: keepMap[g.key] === item.id }"></span>
            </button>
            <span v-if="keepMap[g.key] === item.id" class="dup-keep-chip">{{ $t("dupKeep") }}</span>
            <span class="dup-row-main">
              <span class="dup-row-title" @click="openEntry(item.url)">{{ item.title || item.url }}</span>
              <span class="dup-row-url" :title="item.url">{{ item.url }}</span>
            </span>
            <span class="dup-row-path">{{ item.pathText }}</span>
            <span class="dup-row-date">{{ fmtDate(item.dateAdded) }}</span>
          </div>
        </div>
      </template>
    </div>
  </DefaultLayout>
</template>

<style scoped>
.dup-idle {
  margin-top: 24px;
  text-align: center;
  padding: 32px 0 48px;
}
.dup-idle-tip {
  margin: 0 0 16px;
  font-size: 12px;
  color: var(--muted-text-color);
}
.dup-btn.primary.big {
  padding: 4px 18px;
  font-size: 12px;
  font-weight: 600;
  border: none;
  border-radius: 7px;
  color: #fff;
  background: #18a058;
  cursor: pointer;}
.dup-btn.primary.big:hover {
  background: #15914e;
}
.dup-bar-spacer {
  flex: 1;
}
.dup-empty-rescan {
  margin-left: 8px;
}
.dup-page {
  /* 通栏两行式头部：页根全宽，padding 对齐首页 organizer-shell 的 8px/10px 规格 */
  padding: 8px 10px 40px;
}
.dup-page > *:not(.page-navrow) {
  /* 内容列居中（navrow 除外——它要通栏与首页 row2 对齐） */
  max-width: 860px;
  margin-left: auto;
  margin-right: auto;
}
.dup-head { margin-bottom: 16px; }
.dup-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.dup-title { font-size: 20px; font-weight: 600; }
.dup-desc {
  margin: 4px 0 8px;
  font-size: 11px;
  line-height: 1.6;
  color: var(--muted-text-color);}
.dup-stats {
  font-size: 13px;
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.dup-links { display: inline-flex; gap: 12px; }
.dup-links a {
  color: #18a058;
  cursor: pointer;
  font-size: 13px;
}
.dup-batchbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  border-top: 1px solid rgba(128, 128, 128, .18);
  margin-bottom: 12px;
}
.dup-tip { font-size: 12px; opacity: .65; }
.dup-empty {
  text-align: center;
  padding: 60px 0;
  opacity: .6;
  font-size: 14px;
}
.dup-group {
  border: 1px solid rgb(226 232 240);
  border-radius: 12px;
  background: var(--panel-color);
  box-shadow: 0 8px 26px rgb(15 23 42 / 6%);
  margin-bottom: 12px;
  overflow: hidden;
}
.dark .dup-group {
  border-color: #444;
}
.dup-group.dismissed { opacity: .45; }
.dup-group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: rgba(128, 128, 128, .07);
}
.dup-favicon { width: 16px; height: 16px; border-radius: 3px; }
.dup-group-url {
  font-weight: 600;
  font-size: 13px;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dup-group-count { font-size: 12px; opacity: .6; }
.dup-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  border-top: 1px solid rgba(128, 128, 128, .1);
  font-size: 13px;
}
.dup-row.redundant { background: rgba(220, 38, 38, .04); }
.dup-row.keeper { background: rgba(24, 160, 88, .05); }
.dup-keep-radio {
  background: none;
  border: none;
  cursor: pointer;
  padding: 2px;
  flex: none;
}
.radio-dot {
  display: inline-block;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid rgba(128, 128, 128, .5);
  vertical-align: middle;
}
.radio-dot.on {
  border-color: #18a058;
  background: #18a058;
  box-shadow: inset 0 0 0 2px #fff;
}
.dup-keep-chip {
  flex: none;
  font-size: 11px;
  color: #18a058;
  border: 1px solid rgba(24, 160, 88, .4);
  border-radius: 999px;
  padding: 0 8px;
  line-height: 18px;
}
.dup-row-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.dup-row-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  width: fit-content;
  max-width: 100%;
}
.dup-row-url {
  font-size: 11px;
  opacity: .45;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dup-suspect-head {
  margin: 20px 0 10px;
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.dup-suspect-title { font-size: 15px; font-weight: 600; }
.dup-suspect-desc { font-size: 12px; opacity: .6; }
.dup-group.suspect { border-style: dashed; }
.dup-row-title:hover { color: #18a058; }
.dup-row-path {
  flex: none;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  opacity: .55;
}
.dup-row-date { flex: none; font-size: 12px; opacity: .45; }
.dup-btn {
  border: 1px solid rgb(203 213 225);
  background: transparent;
  border-radius: 7px;
  padding: 2px 10px;
  font-size: 11px;
  color: inherit;
  cursor: pointer;
  white-space: nowrap;}
.dup-btn:hover { border-color: #18a058; color: #18a058; }
.dup-btn.small { padding: 2px 10px; font-size: 12px; }
.dup-btn.ghost { border-color: transparent; opacity: .7; }
.dup-btn.ghost:hover { opacity: 1; }
.dup-btn.danger {
  background: #d03050;
  border-color: #d03050;
  color: #fff;
}
.dup-btn.danger:hover { background: #b62a46; color: #fff; }
.dup-btn:disabled { opacity: .4; cursor: not-allowed; }
</style>
