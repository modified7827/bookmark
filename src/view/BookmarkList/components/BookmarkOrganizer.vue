<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch, type Ref } from "vue";
import PageFrame from "@/view/shared/PageFrame.vue";
import debounce from "debounce";
import { LinkOutlined } from "@ant-design/icons-vue";
import type { TreeNode } from "../../../../types";
import {
  flattenOrganizerGroups,
  resolveGroupOrder,
  type OrganizerGroup
} from "@/util/bookmarkOrganizer";
import { allBookmark, getTree, setAllBookmark, useAppData } from "@/util/useAppData";
import { useContextMenu } from "@/view/BookmarkList/components/contextMenu/useContextMenu";
import { useMessage } from "@/util/useMessage";
import { useI18n } from "vue-i18n";
import { useSettingStore } from "@/store/settingStore";
import { BOOKMARK_ORGANIZER_GROUP_ORDER_KEY, BOOKMARK_ORGANIZER_PINNED_KEY } from "@/util/constants";
import { listRecycleBin, recycleBinVersion } from "@/util/recycleBin";
import { getSessionUsageMap, storageGet, storageSet } from "@/util/storage";
import { deadLinkVersion, getDeadLinkResults, type DeadLinkEntry } from "@/util/deadLinkScan";
import { compareUsage, groupUsageScore, sortByUsage, withUsage } from "@/util/bookmarkUsage";
import { resizeWidthContainer } from "@/util/appUtil";
import { useOrganizerDrag } from "@/view/BookmarkList/components/useOrganizerDrag";

const { clickBookmark, selectStatus, inSelectNodeIdx, isInSelectNode, cutNodes, data } = useAppData();
const contextMenu = useContextMenu();
const message = useMessage();
const settingStore = useSettingStore();
const { t } = useI18n();

const frameRef = ref<{ scroller?: HTMLElement }>();
const scrollerRef = computed(() => frameRef.value?.scroller) as unknown as Ref<HTMLElement | undefined>;
// 到顶部/到底部悬浮按钮：顶部不出现"去顶部"，底部不出现"去底部"，内容不溢出时都不出现
const showScrollTop = ref(false);
const showScrollBottom = ref(false);
const updateScrollButtons = () => {
  const el = scrollerRef.value;
  if (!el) {
    return;
  }
  const threshold = 8;
  showScrollTop.value = el.scrollTop > threshold;
  showScrollBottom.value = el.scrollTop + el.clientHeight < el.scrollHeight - threshold;
}
const scrollToEdge = (edge: "top" | "bottom") => {
  const el = scrollerRef.value;
  el?.scrollTo({ top: edge === "top" ? 0 : el.scrollHeight, behavior: "smooth" });
}
const groupOrder = ref<string[]>(storageGet<string[]>(BOOKMARK_ORGANIZER_GROUP_ORDER_KEY) ?? []);
const pinnedGroupIds = ref<string[]>(storageGet<string[]>(BOOKMARK_ORGANIZER_PINNED_KEY) ?? []);

const groups = computed(() => flattenOrganizerGroups(allBookmark));
const groupMap = computed(() => new Map(groups.value.map(group => [group.id, group])));
const usageOptions = computed(() => ({
  frequency: settingStore.organizerSortByFrequency,
  recent: settingStore.organizerSortByRecent
}));
// 会话内冻结的使用数据快照：排序输入在页面生命周期内固定，卡片不会在用户操作中跳位
const usageMap = getSessionUsageMap();
const sortGroupItems = (items: TreeNode[]) => {
  // 两个智能排序开关都关闭时保持手动顺序（含分隔线位置），不做任何重排
  if (!usageOptions.value.frequency && !usageOptions.value.recent) {
    return items;
  }
  const rows = items.map(item => withUsage(item, usageMap));
  return sortByUsage(rows, usageOptions.value);
};
// Edge 工作区目录：根路径首段为"工作区"/"Workspaces"。其书签懒加载，未进入过几乎为空
const isWorkspaceGroup = (group: OrganizerGroup) => {
  const root = group.pathParts[0] ?? "";
  return root === "工作区" || root === "Workspaces";
}

// 瀑布流分栏：按容器宽度确定列数，贪心把卡片放进当前最矮列（CSS multicol 对不等高卡片平衡很差，产生大片空白）
const masonryColCount = ref(1);
const updateMasonryColCount = () => {
  const w = window.innerWidth;
  // 与 CSS 断点一致：全屏(>=840)目标列宽 285，弹窗 224；列间距 10/13
  const target = w >= 840 ? 285 : 224;
  const gap = w >= 840 ? 13 : 10;
  const padding = w >= 840 ? 28 : 20;
  masonryColCount.value = Math.max(1, Math.floor((w - padding + gap) / (target + gap)));
};
// 高度估算：头部 44 + 底部 30 + 行*31（空列表 24）+ 卡片间距
const estimateCardHeight = (group: OrganizerGroup) => {
  const rows = group.items.length || 0;
  return 44 + 30 + (rows ? rows * 31 : 24) + 12;
};
const masonryColumns = computed(() => {
  const cols = Math.max(1, masonryColCount.value);
  const heights = new Array(cols).fill(0);
  const buckets: OrganizerGroup[][] = Array.from({ length: cols }, () => []);
  for (const group of orderedGroups.value) {
    let shortest = 0;
    for (let i = 1; i < cols; i++) {
      if (heights[i] < heights[shortest]) shortest = i;
    }
    buckets[shortest].push(group);
    heights[shortest] += estimateCardHeight(group);
  }
  return buckets;
});

// 特殊卡片（最近使用/最近添加 Top10）：固定占据 1、2 位，不参与卡片排序；
// 内容为全库书签按使用数据/添加时间的实时截取，随排序信号变动
const SPECIAL_CARD_IDS = ["special-top-used", "special-recent"];
const isSpecialCard = (group: OrganizerGroup) => SPECIAL_CARD_IDS.includes(group.id);
const makeSpecialNode = (id: string, title: string) => ({ id, title } as unknown as TreeNode);

const specialCards = computed(() => {
  const cards: OrganizerGroup[] = [];
  const allItems = Object.values(allBookmark).filter(node => node.url);
  const usageOpts = { frequency: true, recent: true };
  if (settingStore.organizerShowTopUsedCard) {
    const items = allItems
      .map(item => withUsage(item, usageMap))
      .filter(item => (item.count ?? 0) > 0)
      .sort((a, b) => compareUsage(a, b, usageOpts))
      .slice(0, 10);
    cards.push({
      id: "special-top-used",
      node: makeSpecialNode("special-top-used", t("organizerTopUsedCard")),
      pathParts: [t("organizerTopUsedCard")],
      items,
      subfolderCount: 0,
      tone: "hsl(43 74% 49%)"
    });
  }
  if (settingStore.organizerShowRecentCard) {
    const items = [...allItems]
      .sort((a, b) => (b.dateAdded ?? 0) - (a.dateAdded ?? 0))
      .slice(0, 10);
    cards.push({
      id: "special-recent",
      node: makeSpecialNode("special-recent", t("organizerRecentCard")),
      pathParts: [t("organizerRecentCard")],
      items,
      subfolderCount: 0,
      tone: "hsl(152 60% 42%)"
    });
  }
  return cards;
});

const orderedGroups = computed(() => {
  const orderedIds = resolveGroupOrder(groups.value.map(group => group.id), groupOrder.value);
  const naturalGroups = orderedIds.map(id => groupMap.value.get(id)).filter((group): group is OrganizerGroup => !!group);
  const naturalIndex = new Map(naturalGroups.map((group, index) => [group.id, index]));
  const pinnedSet = new Set(pinnedGroupIds.value);
  const pinned = pinnedGroupIds.value.map(id => groupMap.value.get(id)).filter((group): group is OrganizerGroup => !!group);
  const unpinned = naturalGroups.filter(group => !pinnedSet.has(group.id));
  if (usageOptions.value.frequency || usageOptions.value.recent) {
    unpinned.sort((a, b) => groupUsageScore(b.items.map(item => withUsage(item, usageMap)), usageOptions.value)
      - groupUsageScore(a.items.map(item => withUsage(item, usageMap)), usageOptions.value)
      || (naturalIndex.get(a.id) ?? 0) - (naturalIndex.get(b.id) ?? 0));
  }
  const merged = [...pinned, ...unpinned].map(group => ({ ...group, items: sortGroupItems(group.items) }));
  const visible = settingStore.showWorkspaceGroups ? merged : merged.filter(group => !isWorkspaceGroup(group));
  return [...specialCards.value, ...visible];
});
// 死链标记：响应式读取（扫描/移除标记时实时刷新）。纯视觉徽标不影响排序，无需会话冻结
const deadMarkMap = computed(() => {
  deadLinkVersion.value;
  return getDeadLinkResults();
});
const deadMarkOf = (item: TreeNode): DeadLinkEntry | undefined => {
  const entry = deadMarkMap.value[item.id];
  if (!entry || entry.dismissed || entry.status === "ok") return undefined;
  return entry;
};
const deadMarkText = (entry: DeadLinkEntry) => {
  if (entry.httpStatus) return String(entry.httpStatus);
  if (entry.error === "timeout") return "超时";
  return "失效";
};
const openDeadLinkPage = () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("index.html#/deadlinks"), active: true });
};
const openDuplicatePage = () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("index.html#/duplicates"), active: true });
};
// 回收站数量徽章：与设置开关联动，实时监听写入版本号
const binCount = ref(0);
const refreshBinCount = async () => {
  binCount.value = (await listRecycleBin()).length;
};
watch(recycleBinVersion, refreshBinCount);
onMounted(refreshBinCount);
const recycleBinLabel = computed(() =>
  binCount.value && settingStore.showRecycleBinBadge
    ? `${t("recycleBinEntry")}(${binCount.value > 99 ? "99+" : binCount.value})`
    : t("recycleBinEntry")
);

const openRecycleBinPage = () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("index.html#/recyclebin"), active: true });
};
const bookmarkTotal = computed(() => groups.value.reduce((total, group) => total + group.items.filter(item => item.url).length, 0));

const persistGroupOrder = () => {
  storageSet(BOOKMARK_ORGANIZER_GROUP_ORDER_KEY, groupOrder.value);
};
const persistPinnedGroups = () => {
  storageSet(BOOKMARK_ORGANIZER_PINNED_KEY, pinnedGroupIds.value);
};
const isPinnedGroup = (group: OrganizerGroup) => pinnedGroupIds.value.includes(group.id);

const faviconURL = (url: string) => {
  const faviconUrl = new URL(chrome.runtime.getURL("/_favicon/"));
  faviconUrl.searchParams.set("pageUrl", url);
  faviconUrl.searchParams.set("size", "32");
  return faviconUrl.toString();
};

// 访问次数勋章分档：金/银/铜，与列表视图同规则
const usageBadgeTier = (count?: number) => {
  if (count === undefined) return "";
  if (count >= 20) return "tier-gold";
  if (count >= 10) return "tier-silver";
  if (count >= 5) return "tier-bronze";
  return "";
};

const hostName = (url?: string) => {
  if (!url) {
    return "";
  }
  try {
    return new URL(url).hostname.replace(/^www\./, "") || url;
  } catch (_) {
    return url;
  }
};

const rowTitle = (item: TreeNode, group: OrganizerGroup) => {
  return [item.title, item.url, group.pathParts.join(" / ")].filter(Boolean).join("\n");
};

const itemClick = (item: TreeNode) => {
  if (selectStatus()) {
    const index = inSelectNodeIdx(item);
    if (index === -1) {
      data.selectNodes.push(item);
    } else {
      data.selectNodes.splice(index, 1);
    }
  } else {
    clickBookmark(item);
  }
};

const backOpen = (event: MouseEvent, item: TreeNode) => {
  if (event.button === 1 && settingStore.middleMouseBackgroundOpen && item.url) {
    event.preventDefault();
    clickBookmark(item, false);
  }
};

// 卡内多选：全选为幂等切换（全选状态下再点则全部取消）
const groupSelectableItems = (group: OrganizerGroup) => group.items;
const isGroupFullySelected = (group: OrganizerGroup) => {
  const items = groupSelectableItems(group);
  return items.length > 0 && items.every(i => isInSelectNode(i));
};
const toggleGroupSelect = (group: OrganizerGroup) => {
  const items = groupSelectableItems(group);
  if (isGroupFullySelected(group)) {
    const ids = new Set(items.map(i => i.id));
    data.selectNodes = data.selectNodes.filter(n => !ids.has(n.id));
  } else {
    for (const i of items) {
      if (!isInSelectNode(i)) {
        data.selectNodes.push(i);
      }
    }
  }
};

// 点击吸附卡头：平滑滚动使卡片顶部对齐滚动区上沿，等于回到该卡起始位置
const scrollToCardStart = (event: MouseEvent) => {
  const article = (event.currentTarget as HTMLElement).closest('article');
  article?.scrollIntoView({ behavior: "smooth", block: "start" });
};

const pinGroup = (group: OrganizerGroup) => {
  const path = group.pathParts.join(" / ");
  if (isPinnedGroup(group)) {
    pinnedGroupIds.value = pinnedGroupIds.value.filter(id => id !== group.id);
    persistPinnedGroups();
    message?.(t("organizerUnpinned", { msg: path }));
    return;
  }
  pinnedGroupIds.value = [group.id, ...pinnedGroupIds.value.filter(id => id !== group.id)];
  persistPinnedGroups();
  scrollerRef.value?.scrollTo({ top: 0, behavior: "smooth" });
  message?.(t("organizerPinned", { msg: path }));
};

const resetGroupOrder = () => {
  groupOrder.value = [];
  pinnedGroupIds.value = [];
  persistGroupOrder();
  persistPinnedGroups();
  message?.(t("organizerOrderReset"));
};

watch(orderedGroups, () => {
  void nextTick(updateScrollButtons);
});
const handleWindowResizeAndMasonry = () => {
  updateMasonryColCount();
  handleWindowResize();
};

onMounted(() => {
  void nextTick(updateScrollButtons);
});

const loadAllBookmarks = async () => {
  setAllBookmark(await getTree());
};

const {
  dragState,
  startBookmarkDrag,
  startGroupDrag,
  onDragOver,
  onDrop,
  cleanupDrag,
  stopAutoScroll,
  rowDropClass,
  listDropClass,
  groupDropClass
} = useOrganizerDrag({
  scrollerRef,
  groupMap,
  orderedGroups,
  groupOrder,
  pinnedGroupIds,
  persistGroupOrder,
  persistPinnedGroups,
  loadAllBookmarks
});


const groupBookmarkCount = (group: OrganizerGroup) => group.items.filter(item => item.url).length;

const scheduleRefresh = debounce(loadAllBookmarks, 80);
const handleBookmarkChange = () => {
  scheduleRefresh();
};
const handleWindowResize = debounce(() => {
  void resizeWidthContainer();
}, 120);

onMounted(() => {
  if (groups.value.length === 0) {
    void loadAllBookmarks();
  }
  chrome.bookmarks.onCreated.addListener(handleBookmarkChange);
  chrome.bookmarks.onRemoved.addListener(handleBookmarkChange);
  chrome.bookmarks.onChanged.addListener(handleBookmarkChange);
  chrome.bookmarks.onMoved.addListener(handleBookmarkChange);
  chrome.bookmarks.onChildrenReordered?.addListener(handleBookmarkChange);
  updateMasonryColCount();
  window.addEventListener("resize", handleWindowResizeAndMasonry);
});

onUnmounted(() => {
  window.removeEventListener("resize", handleWindowResizeAndMasonry);
  chrome.bookmarks.onCreated.removeListener(handleBookmarkChange);
  chrome.bookmarks.onRemoved.removeListener(handleBookmarkChange);
  chrome.bookmarks.onChanged.removeListener(handleBookmarkChange);
  chrome.bookmarks.onMoved.removeListener(handleBookmarkChange);
  chrome.bookmarks.onChildrenReordered?.removeListener(handleBookmarkChange);
  stopAutoScroll();
});
</script>

<template>
  <PageFrame ref="frameRef" bottom @dragover="onDragOver" @drop="onDrop" @dragend="cleanupDrag" @scroll="updateScrollButtons">
    <template #stats>
      <span>{{ $t("organizerStatsFolders", { num: orderedGroups.length - specialCards.length }) }}</span>
      <span>{{ $t("organizerStatsBookmarks", { num: bookmarkTotal }) }}</span>
    </template>
    <template #actions>
      <button class="ui-btn" type="button" @click="openDeadLinkPage">{{ $t("deadLinkEntry") }}</button>
      <button class="ui-btn" type="button" @click="openDuplicatePage">{{ $t("dupEntry") }}</button>
      <button class="ui-btn" type="button" @click="openRecycleBinPage">{{ recycleBinLabel }}</button>
      <button class="ui-btn" type="button" @click="resetGroupOrder">{{ $t("organizerResetOrder") }}</button>
    </template>
    <div v-if="orderedGroups.length === 0" class="organizer-empty-page">{{ $t("emptyMessage") }}</div>
    <template v-else>
      <div v-if="!settingStore.organizerHintDismissed" class="ui-tipbar organizer-tipbar">
        <span class="flex-1">{{ $t("organizerHint") }}</span>
        <button type="button" class="ui-icon-btn tipbar-close" :title="$t('organizerHintClose')" :aria-label="$t('organizerHintClose')"
          @click="settingStore.organizerHintDismissed = true">×</button>
      </div>
      <div class="organizer-masonry">
        <div v-for="(col, colIdx) in masonryColumns" :key="colIdx" class="masonry-col">
        <article v-for="group in col" :key="group.id" class="group-card"
          :class="[groupDropClass(group), isPinnedGroup(group) ? 'pinned-card' : '']" :style="{ '--tone': group.tone }" :data-group-card="group.id">
          <header class="card-head" :class="{ 'workspace-head': isWorkspaceGroup(group) }" :title="isWorkspaceGroup(group) ? group.pathParts.join(' / ') + '\n' + $t('organizerEnterWorkspace') : group.pathParts.join(' / ')"
            @click="isWorkspaceGroup(group) ? clickBookmark(group.node) : scrollToCardStart($event)"
            @contextmenu="!isSpecialCard(group) && contextMenu.createContextMenu($event, group.node)">
            <span v-if="!isSpecialCard(group)" class="card-handle" draggable="true" :title="$t('organizerDragGroup')" @dragstart.stop="startGroupDrag($event, group)">
              ⋮⋮
            </span>
            <div class="path-wrap">
              <div class="path-label">
                <span class="path-part leaf">{{ group.pathParts[group.pathParts.length - 1] }}</span>
              </div>
              <div v-if="group.pathParts.length > 1" class="path-sub">{{ group.pathParts.slice(0, -1).join(" / ") }}</div>
            </div>
            <span class="order-badge">#{{ String(orderedGroups.indexOf(group) + 1).padStart(2, "0") }}</span>
            <button v-if="selectStatus()" class="ui-btn select-all-btn" type="button" @click.stop="toggleGroupSelect(group)">
              {{ isGroupFullySelected(group) ? $t("organizerDeselectAll") : $t("organizerSelectAll") }}
            </button>
            <button v-else-if="!isSpecialCard(group)" class="ui-btn" :class="{ pinned: isPinnedGroup(group) }" type="button" @click.stop="pinGroup(group)">
              {{ isPinnedGroup(group) ? $t("organizerUnpin") : $t("organizerPin") }}
            </button>
          </header>

          <div class="bookmark-list" :class="listDropClass(group)">
            <template v-if="group.items.length">
              <div v-for="(item, itemIndex) in group.items" :key="item.id" class="bookmark-row" :class="[
                rowDropClass(item),
                item.active || isInSelectNode(item) ? 'hover-active' : '',
                cutNodes.find(cutNode => cutNode.id === item.id) ? 'opacity-50' : '',
                dragState.type === 'bookmark' && dragState.itemId === item.id ? 'drag-source' : '',
              ]" :data-bookmark-row="item.id" :data-item-id="item.id" :data-group-id="group.id"
                :data-visual-index="itemIndex" :title="rowTitle(item, group)" draggable="true"
                @dragstart.stop="startBookmarkDrag($event, item, group)" @click="itemClick(item)"
                @mousedown="backOpen($event, item)" @contextmenu="contextMenu.createContextMenu($event, item)">
                  <span class="favicon">
                    <img v-if="item.url && !data.isFirefox" loading="lazy" :src="faviconURL(item.url)" alt="">
                    <LinkOutlined v-else />
                  </span>
                  <span class="bookmark-main">
                    <span class="usage-badge" :class="usageBadgeTier(item.count)" v-if="group.id === 'special-top-used' && item.count !== undefined"
                          :title="`${item.count}`">
                      {{ item.count > 99 ? "99+" : item.count }}
                    </span>
                    <span class="bookmark-title">{{ item.title }}</span>
                      <span v-if="deadMarkOf(item)" class="ui-tag dead-mark" :class="{ danger: deadMarkOf(item)!.status === 'dead', warn: deadMarkOf(item)!.status === 'suspect', info: deadMarkOf(item)!.status === 'protected' }">{{ deadMarkText(deadMarkOf(item)!) }}</span>
                    <span class="bookmark-host">{{ hostName(item.url) }}</span>
                  </span>
                  <span v-if="selectStatus()" class="ui-check" :class="{ on: isInSelectNode(item) }"></span>
              </div>
            </template>
            <div v-else class="empty-list">{{ $t("organizerEmpty") }}</div>
          </div>

          <footer class="card-foot">
            <span>{{ $t("organizerBookmarkCount", { num: groupBookmarkCount(group) }) }}</span>
            <span v-if="group.subfolderCount">{{ $t("organizerSubfolderCount", { num: group.subfolderCount }) }}</span>
            <span v-else>{{ $t("organizerSortable") }}</span>
          </footer>
        </article>
        </div>
      </div>
    </template>
    <template #overlay>
    <div class="scroll-edge-btns">
      <button v-if="showScrollTop" type="button" class="ui-fab" :title="$t('organizerScrollTop')" @click="scrollToEdge('top')">↑</button>
      <button v-if="showScrollBottom" type="button" class="ui-fab" :title="$t('organizerScrollBottom')" @click="scrollToEdge('bottom')">↓</button>
    </div>
    </template>
  </PageFrame>
</template>

<style scoped src="./bookmarkOrganizer.css"></style>

