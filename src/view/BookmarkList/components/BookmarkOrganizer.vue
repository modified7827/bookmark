<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import debounce from "debounce";
import { LinkOutlined } from "@ant-design/icons-vue";
import type { TreeNode } from "../../../../types";
import {
  flattenOrganizerGroups,
  isSeparatorNode,
  resolveGroupOrder,
  type OrganizerGroup
} from "@/util/bookmarkOrganizer";
import { allBookmark, getTree, setAllBookmark, useAppData } from "@/util/useAppData";
import { useContextMenu } from "@/view/BookmarkList/components/contextMenu/useContextMenu";
import { useMessage } from "@/util/useMessage";
import { useI18n } from "vue-i18n";
import { useSettingStore } from "@/store/settingStore";
import { BOOKMARK_ORGANIZER_GROUP_ORDER_KEY, BOOKMARK_ORGANIZER_PINNED_KEY } from "@/util/constants";
import { bookmarkUsageVersion, getBookmarkUsageMap, storageGet, storageSet } from "@/util/storage";
import { groupUsageScore, sortByUsage, withUsage } from "@/util/bookmarkUsage";
import { createTab, resizeWidthContainer } from "@/util/appUtil";
import { useOrganizerDrag } from "@/view/BookmarkList/components/useOrganizerDrag";

const { clickBookmark, selectStatus, inSelectNodeIdx, isInSelectNode, cutNodes, data } = useAppData();
const contextMenu = useContextMenu();
const message = useMessage();
const settingStore = useSettingStore();
const { t } = useI18n();

const scrollerRef = ref<HTMLElement>();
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
const usageMap = computed(() => {
  bookmarkUsageVersion.value;
  return getBookmarkUsageMap();
});
const sortGroupItems = (items: TreeNode[]) => {
  // 两个智能排序开关都关闭时保持手动顺序（含分隔线位置），不做任何重排
  if (!usageOptions.value.frequency && !usageOptions.value.recent) {
    return items;
  }
  const rows = items.map(item => withUsage(item, usageMap.value));
  const sortableRows = rows.filter(item => !isSeparatorNode(item));
  const separatorRows = rows.filter(item => isSeparatorNode(item));
  return [...sortByUsage(sortableRows, usageOptions.value), ...separatorRows];
};
// Edge 工作区目录：根路径首段为"工作区"/"Workspaces"。其书签懒加载，未进入过几乎为空
const isWorkspaceGroup = (group: OrganizerGroup) => {
  const root = group.pathParts[0] ?? "";
  return root === "工作区" || root === "Workspaces";
}

const orderedGroups = computed(() => {
  const orderedIds = resolveGroupOrder(groups.value.map(group => group.id), groupOrder.value);
  const naturalGroups = orderedIds.map(id => groupMap.value.get(id)).filter((group): group is OrganizerGroup => !!group);
  const naturalIndex = new Map(naturalGroups.map((group, index) => [group.id, index]));
  const pinnedSet = new Set(pinnedGroupIds.value);
  const pinned = pinnedGroupIds.value.map(id => groupMap.value.get(id)).filter((group): group is OrganizerGroup => !!group);
  const unpinned = naturalGroups.filter(group => !pinnedSet.has(group.id));
  if (usageOptions.value.frequency || usageOptions.value.recent) {
    unpinned.sort((a, b) => groupUsageScore(b.items.map(item => withUsage(item, usageMap.value)), usageOptions.value)
      - groupUsageScore(a.items.map(item => withUsage(item, usageMap.value)), usageOptions.value)
      || (naturalIndex.get(a.id) ?? 0) - (naturalIndex.get(b.id) ?? 0));
  }
  const merged = [...pinned, ...unpinned].map(group => ({ ...group, items: sortGroupItems(group.items) }));
  return settingStore.showWorkspaceGroups ? merged : merged.filter(group => !isWorkspaceGroup(group));
});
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
  if (isSeparatorNode(item)) {
    return;
  }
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
onMounted(() => {
  void nextTick(updateScrollButtons);
});

const openFullPage = () => {
  createTab(chrome.runtime.getURL("index.html"), true);
};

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
  window.addEventListener("resize", handleWindowResize);
});

onUnmounted(() => {
  window.removeEventListener("resize", handleWindowResize);
  chrome.bookmarks.onCreated.removeListener(handleBookmarkChange);
  chrome.bookmarks.onRemoved.removeListener(handleBookmarkChange);
  chrome.bookmarks.onChanged.removeListener(handleBookmarkChange);
  chrome.bookmarks.onMoved.removeListener(handleBookmarkChange);
  chrome.bookmarks.onChildrenReordered?.removeListener(handleBookmarkChange);
  stopAutoScroll();
});
</script>

<template>
  <section class="organizer-shell">
    <div class="organizer-status">
      <div class="organizer-stats">
        <span>{{ $t("organizerStatsFolders", { num: orderedGroups.length }) }}</span>
        <span>{{ $t("organizerStatsBookmarks", { num: bookmarkTotal }) }}</span>
        <span class="organizer-hint">{{ $t("organizerHint") }}</span>
      </div>
      <div class="organizer-actions">
        <button class="organizer-reset fullpage-btn" type="button" @click="openFullPage">
          {{ $t("organizerOpenFullPage") }}
        </button>
        <button class="organizer-reset" type="button" @click="resetGroupOrder">
          {{ $t("organizerResetOrder") }}
        </button>
      </div>
    </div>

    <div v-if="orderedGroups.length === 0" class="organizer-empty-page">
      {{ $t("emptyMessage") }}
    </div>
    <div v-else ref="scrollerRef" class="organizer-scroller vertical-scroll-container" @dragover="onDragOver" @drop="onDrop"
      @dragend="cleanupDrag" @scroll="updateScrollButtons">
      <div class="organizer-masonry">
        <article v-for="(group, groupIndex) in orderedGroups" :key="group.id" class="group-card"
          :class="[groupDropClass(group), isPinnedGroup(group) ? 'pinned-card' : '']" :style="{ '--tone': group.tone }" :data-group-card="group.id">
          <header class="card-head" :class="{ 'workspace-head': isWorkspaceGroup(group) }" :title="isWorkspaceGroup(group) ? group.pathParts.join(' / ') + '\n' + $t('organizerEnterWorkspace') : group.pathParts.join(' / ')"
            @click="isWorkspaceGroup(group) && clickBookmark(group.node)"
            @contextmenu="contextMenu.createContextMenu($event, group.node)">
            <span class="card-handle" draggable="true" :title="$t('organizerDragGroup')" @dragstart.stop="startGroupDrag($event, group)">
              ⋮⋮
            </span>
            <div class="path-wrap">
              <div class="path-label">
                <template v-for="(part, partIndex) in group.pathParts" :key="partIndex">
                  <span v-if="partIndex > 0" class="slash">/</span>
                  <span class="path-part" :class="{ root: partIndex === 0 }">{{ part }}</span>
                </template>
              </div>
              <div class="path-sub">{{ group.pathParts.join(" / ") }}</div>
            </div>
            <span class="order-badge">#{{ String(groupIndex + 1).padStart(2, "0") }}</span>
            <button class="pin-btn" :class="{ pinned: isPinnedGroup(group) }" type="button" @click.stop="pinGroup(group)">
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
                item.isSeparator ? 'separator-row' : ''
              ]" :data-bookmark-row="item.id" :data-item-id="item.id" :data-group-id="group.id"
                :data-visual-index="itemIndex" :title="rowTitle(item, group)" draggable="true"
                @dragstart.stop="startBookmarkDrag($event, item, group)" @click="itemClick(item)"
                @mousedown="backOpen($event, item)" @contextmenu="contextMenu.createContextMenu($event, item)">
                <template v-if="!item.isSeparator">
                  <span class="favicon" :style="{ backgroundColor: group.tone }">
                    <img v-if="item.url && !data.isFirefox" loading="lazy" :src="faviconURL(item.url)" alt="">
                    <LinkOutlined v-else />
                  </span>
                  <span class="bookmark-main">
                    <span class="bookmark-title">{{ item.title }}</span>
                    <span class="bookmark-host">{{ hostName(item.url) }}</span>
                  </span>
                  <span class="row-grip">⋮</span>
                </template>
                <div v-else class="separator-line"></div>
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
    <div class="scroll-edge-btns">
      <button v-if="showScrollTop" type="button" class="scroll-edge-btn" :title="$t('organizerScrollTop')" @click="scrollToEdge('top')">↑</button>
      <button v-if="showScrollBottom" type="button" class="scroll-edge-btn" :title="$t('organizerScrollBottom')" @click="scrollToEdge('bottom')">↓</button>
    </div>
  </section>
</template>

<style scoped src="./bookmarkOrganizer.css"></style>

