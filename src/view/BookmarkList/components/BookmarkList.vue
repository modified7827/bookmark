<script setup lang="ts">
import folderImg from "@/assets/folder.png";
import { allBookmark, useAppData } from "@/util/useAppData";
import { useSettingStore } from "@/store/settingStore";
import { computed, inject, onMounted, onUnmounted, reactive, ref } from "vue";
import { contentMaxHeightAndWidth } from "@/util/style";
import Sortable, { type SortableEvent } from "sortablejs";
import { useTreeNodeHover } from "@/util/useTreeNodeHover";
import { useContextMenu } from "@/view/BookmarkList/components/contextMenu/useContextMenu";
import { every } from "@/util/appUtil";
import type { TreeNode } from "../../../../types";
import { PROVIDE_LAYOUT_CONTEXT_MENU_FUNCTION_SET } from "@/util/constants";
import { useI18n } from "vue-i18n";
import debounce from "debounce";
import { useConfirmDialog } from "@/view/BookmarkList/components/dialog/useDialog";
import { LinkOutlined } from "@ant-design/icons-vue";
let {
  data,
  clickBookmark,
  selectStatus,
  inSelectNodeIdx,
  cutNodes,
  getLastNode,
  specialTreeNode,
  isSpecialTreeNode,
  isInSelectNode,
  getSpecialTreeNodeKey,
} = useAppData();

function faviconURL(u: string) {
  const url = new URL(chrome.runtime.getURL('/_favicon/'));
  url.searchParams.set('pageUrl', u);
  url.searchParams.set('size', '32');
  return url.toString();
}

let settingStore = useSettingStore();

let {
  hoverEnterEvent,
  hoverLeaveEvent
} = useTreeNodeHover();

const widthStyle = computed(() => `width: ${settingStore.columnWidth}rem`);
const isSearchResultMode = computed(() => getLastNode()?.id === specialTreeNode.search.id);

// 宽窗口（与全屏 840 断点一致）行内展示所在路径——混源视图（最近/常用）尤其需要位置上下文
const containerWidth = ref(0);
const windowHeight = ref(window.innerHeight);
const showPathMeta = computed(() => containerWidth.value >= 840);
let resizeObserver: ResizeObserver | undefined;
const updateWindowHeight = () => {
  windowHeight.value = window.innerHeight;
};

// 最近添加/常用书签 = 扫一眼视图：截断到刚好铺满一屏，不滚动；
// 列数与首页瀑布同节奏封顶 4 列（数量与布局双重封顶），全屏回归克制密度
const isGlanceView = computed(() => {
  const id = getLastNode()?.id;
  return id === specialTreeNode.recently.id || id === specialTreeNode.frequently.id;
});
// 列数标准：标准窗(520) 2 列 / 大窗(800) 3 列 / 全屏(≥840) 4 列——用户钦定
const listCols = computed(() => {
  const w = containerWidth.value;
  if (!w) return 2;
  if (w >= 840) return 4;
  if (w >= 640) return 3;
  return 2;
});
// 行数预算用视口推算而非容器实测：容器是 max-height 随内容塌缩，
// 实测高度会形成"量少→矮→容量更小"的循环依赖（数量随机跳变的根因）。
// 600px-4rem 是容器设计上限（contentMaxHeightAndWidth），76 = 4rem + 安全余量
const glanceCap = computed(() => {
  if (!containerWidth.value) return 30;
  const rowH = showPathMeta.value ? 50 : 34;
  const budget = Math.min(windowHeight.value, 600) - 76;
  const rows = Math.max(1, Math.floor(budget / rowH));
  return listCols.value * rows;
});
// 内联列数覆盖 scoped CSS 的 auto-fill：minmax(0,1fr) 是关键——grid 项目默认
// min-width:auto 不小于内容最小宽，nowrap 长标题会把轨道撑破窗口（两列溢出根因）
const listGridStyle = computed(() =>
  isSearchResultMode.value ? "" : `grid-template-columns: repeat(${listCols.value}, minmax(0, 1fr))`
);
const displayItems = computed(() =>
  isGlanceView.value ? data.bookmarkTree.slice(0, glanceCap.value) : data.bookmarkTree
);

// 访问次数勋章分档：金/银/铜/普通，高频用户一眼识别
const usageBadgeTier = (count?: number) => {
  if (count === undefined) {
    return "";
  }
  if (count >= 20) {
    return "tier-gold";
  }
  if (count >= 10) {
    return "tier-silver";
  }
  if (count >= 5) {
    return "tier-bronze";
  }
  return "";
}

const getSortList = () => document.getElementById("sortList");
let i18n = useI18n();

const itemClick = (item: TreeNode) => {
  if (selectStatus()) {
    let idx = inSelectNodeIdx(item);
    if (idx === -1) {
      data.selectNodes.push(item);
    } else {
      data.selectNodes.splice(idx, 1);
    }
  } else {
    clickBookmark(item);
  }
}

let dropFolderData = reactive({
  inDrag: false,
  srcDragItem: undefined as TreeNode | undefined,
  dragEnterItem: undefined as TreeNode | undefined,
  canDrop: false
})

const setDropTimer = debounce(() => {
  if (!dropFolderData.inDrag) return;
  if (dropFolderData.srcDragItem?.id === dropFolderData.dragEnterItem?.id) return;
  if (dropFolderData.dragEnterItem && !dropFolderData.dragEnterItem.url) {
    dropFolderData.dragEnterItem.canDrop = true;
    dropFolderData.canDrop = true;
  }
}, 300)


const clearDropTimer = () => {
  dropFolderData.canDrop = false;
  data.bookmarkTree.forEach(v => v.canDrop = false);
}


const dragEnterAndLeave = (e: DragEvent, item: TreeNode, type: "enter" | "leave") => {
  if (item.id === dropFolderData.srcDragItem?.id) return;
  if (type === 'enter') {
    setDropTimer();
    dropFolderData.dragEnterItem = item;
  } else {
    if (item.id === dropFolderData.dragEnterItem?.id) {
      clearDropTimer();
      dropFolderData.dragEnterItem = undefined;
    }
  }
}

onMounted(() => {
  let sortList = getSortList();
  containerWidth.value = sortList?.clientWidth ?? 0;
  resizeObserver = new ResizeObserver(entries => {
    containerWidth.value = entries[0]?.contentRect.width ?? 0;
  });
  if (sortList) resizeObserver.observe(sortList);
  window.addEventListener("resize", updateWindowHeight);
  let tempHoverTime = 0;
  Sortable.create(sortList!, {
    // animation: 50,
    draggable: ".drag",
    swapThreshold: 0.80,
    //设置拖拽缓冲区
    invertSwap: true,
    onStart(evt) {
      dropFolderData.inDrag = true;
      dropFolderData.srcDragItem = data.bookmarkTree[evt.oldIndex!]
      dropFolderData.srcDragItem.active = true;
      tempHoverTime = settingStore.hoverEnterFolderMs;
      settingStore.hoverEnterFolderMs = 0;
    },
    onEnd: async function (/**Event*/evt: SortableEvent) {
      if (evt.oldDraggableIndex !== undefined && evt.newDraggableIndex !== undefined && evt.newDraggableIndex !== evt.oldDraggableIndex) {
        let treeNode = data.bookmarkTree[evt.oldDraggableIndex];
        let offsetIdx = 0;
        let old = data.bookmarkTree.splice(evt.oldDraggableIndex, 1);
        data.bookmarkTree.splice(evt.newDraggableIndex, 0, ...old);
        if (evt.oldDraggableIndex < evt.newDraggableIndex) {
          ++offsetIdx;
        }
        await chrome.bookmarks.move(treeNode.id, {
          index: evt.newDraggableIndex + offsetIdx,
          parentId: treeNode.parentId
        })
      }
      if (dropFolderData.canDrop) {
        let idx = data.bookmarkTree.findIndex(v => v.id === dropFolderData.srcDragItem?.id);
        if (idx !== -1) {
          let dragFrom = data.bookmarkTree.splice(idx, 1)[0];
          await chrome.bookmarks.move(dragFrom.id, {
            parentId: dropFolderData.dragEnterItem?.id
          })
        }
      }
      dropFolderData.srcDragItem!.active = false;
      clearDropTimer();
      settingStore.hoverEnterFolderMs = tempHoverTime;
      dropFolderData.inDrag = false;
    }
  });

  let currentVersion = chrome.runtime.getManifest().version;
  if (settingStore.version !== currentVersion && settingStore.version !== "") {
    dialog.create({
      hiddenCancel: true,
      content: (props, ctx) => i18n.t("updateTips", {
        v: currentVersion
      }),
    })
  }
  settingStore.version = currentVersion;
})

const backOpen = (e: MouseEvent, item: TreeNode) => {
  if (e.button === 1 && settingStore.middleMouseBackgroundOpen) {
    e.preventDefault();
    clickBookmark(item, false);
  }
}

let contextMenu = useContextMenu();
let dialog = useConfirmDialog();

const createContextMenu = (e: MouseEvent, item: TreeNode) => {
  let lastNode = getLastNode();
  let specialTreeNodeKey = getSpecialTreeNodeKey(lastNode.id);
  if (specialTreeNodeKey) {
    contextMenu.createSpecialContextMenu(e, item, specialTreeNodeKey!)
  } else {
    contextMenu.createContextMenu(e, item)
  }
}

// LAYOUT组件空白右键菜单
inject<Function>(PROVIDE_LAYOUT_CONTEXT_MENU_FUNCTION_SET)?.((ev: MouseEvent) => {
  contextMenu.createContextMenu(ev, getLastNode(), true)
})

const hostName = (url: string | undefined) => {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

const itemPathText = (item: TreeNode) => {
  return (allBookmark[item.id]?.fullPath ?? [])
    .slice(1)
    .map(part => part.title)
    .filter(Boolean)
    .join(" / ");
}

const searchMeta = (item: TreeNode) => {
  return [item.url ? hostName(item.url) : i18n.t("folder"), itemPathText(item)].filter(Boolean).join(" · ");
}

const itemTitle = (item: TreeNode) => {
  let title = [item.title];
  item.url && title.push(item.url);
  title.push(allBookmark[item.id]?.fullPath?.map(v => {
    if (v.id === "0") {
      return i18n.t("rootTitle");
    }
    return v.title;
  }).join('-')!);
  return title.join("\n");
}
onUnmounted(() => {
  resizeObserver?.disconnect();
  window.removeEventListener("resize", updateWindowHeight);
});
</script>
<template>
  <div v-if="data.bookmarkTree.length === 0" class="list-empty font-bold flex justify-center items-center"
    :class="[settingStore.fixedHeight ? 'top-1/2 -translate-y-1/2 absolute' : 'h-16', isSearchResultMode ? 'search-result-empty' : '']" :style="widthStyle"
    @contextmenu="contextMenu.createContextMenu($event, getLastNode(), true)">
    {{ isSearchResultMode ? $t("searchEmptyMessage") : $t("emptyMessage") }}
  </div>
  <div id="sortList" class="h-full"
    :class="['overflow-x-hidden overflow-y-auto', isSearchResultMode ? 'search-result-mode vertical-scroll-container' : '']"
    :style="[contentMaxHeightAndWidth, listGridStyle]"
    @contextmenu="contextMenu.createContextMenu($event, getLastNode(), true)">
    <div class="flex items-center border h-8 px-2 cursor-pointer whitespace-nowrap"
      @mouseenter="hoverEnterEvent(item)" @mouseleave="hoverLeaveEvent" @mousedown="backOpen($event, item)"
      @contextmenu="createContextMenu($event, item)" :class="[
        /*因为所有节点公用一个SortAble，所以只能以这种动态类名形式控制*/
        every(
          //不是根节点
          getLastNode().id !== '0',
          //不是特殊节点
          !isSpecialTreeNode(getLastNode().id),
          // 没有多选
          !selectStatus()
        ) ? 'drag' : '',
        // 右键/多选当前高亮
        (item.active || isInSelectNode(item)) ? 'hover-active' : '',
        cutNodes.find(v => v.id === item.id) ? 'border-dashed opacity-50' : '!border-transparent',
        `_bid_${item.id}`,
        'bookmark-list-row',
        dropFolderData.inDrag ? 'drag-cover' : 'hover-color',
        item.canDrop ? '!can-drop' : '',
        isSearchResultMode && index === data.searchActiveIndex ? 'search-keyboard-active' : ''
      ]" :title="itemTitle(item)" @dragenter="dragEnterAndLeave($event, item, 'enter')"
      @dragleave="dragEnterAndLeave($event, item, 'leave')" v-for="(item, index) in displayItems"
      @click="itemClick(item), hoverLeaveEvent()" :key="item.id + item.type">
        <div class="legacy-icon w-4 h-4 flex items-center mr-1">
          <template v-if="!item.url">
            <svg t="1750727008231" class="icon" viewBox="0 0 1024 1024" version="1.1" xmlns="http://www.w3.org/2000/svg"
              p-id="6352">
              <path
                d="M855.04 385.024q19.456 2.048 38.912 10.24t33.792 23.04 21.504 37.376 2.048 54.272q-2.048 8.192-8.192 40.448t-14.336 74.24-18.432 86.528-19.456 76.288q-5.12 18.432-14.848 37.888t-25.088 35.328-36.864 26.112-51.2 10.24l-567.296 0q-21.504 0-44.544-9.216t-42.496-26.112-31.744-40.96-12.288-53.76l0-439.296q0-62.464 33.792-97.792t95.232-35.328l503.808 0q22.528 0 46.592 8.704t43.52 24.064 31.744 35.84 12.288 44.032l0 11.264-53.248 0q-40.96 0-95.744-0.512t-116.736-0.512-115.712-0.512-92.672-0.512l-47.104 0q-26.624 0-41.472 16.896t-23.04 44.544q-8.192 29.696-18.432 62.976t-18.432 61.952q-10.24 33.792-20.48 65.536-2.048 8.192-2.048 13.312 0 17.408 11.776 29.184t29.184 11.776q31.744 0 43.008-39.936l54.272-198.656q133.12 1.024 243.712 1.024l286.72 0z"
                p-id="6353" fill="#F5A623"></path>
            </svg>
          </template>
          <template v-else>
            <img v-if="!data.isFirefox" loading="lazy" :src="faviconURL(item.url ?? '')" alt="" class="w-4">
            <LinkOutlined v-else />
          </template>
        </div>
        <div class="row-text overflow-hidden flex-1 min-w-0 leading-none py-1">
          <div class="row-title overflow-hidden overflow-ellipsis">
            <span class="usage-badge" :class="usageBadgeTier(item.count)" v-if="item.count !== undefined"
                  :title="`${item.count}`">
              {{ item.count > 99 ? "99+" : item.count }}
            </span>
            {{ item.title }}
          </div>
          <div v-if="isSearchResultMode" class="row-meta overflow-hidden overflow-ellipsis">
            {{ searchMeta(item) }}
          </div>
          <div v-else-if="showPathMeta && itemPathText(item)" class="row-meta overflow-hidden overflow-ellipsis">
            {{ itemPathText(item) }}
          </div>
        </div>
    </div>
  </div>
</template>

<style scoped>
.list-empty {
  min-height: 64px;
  border: 1px dashed var(--border-color);
  border-radius: 14px;
  color: var(--muted-text-color);
  background: var(--panel-soft-color);
  font-size: 12px;
}

#sortList:not(.search-result-mode) {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
  align-content: start;
}

.bookmark-list-row {
  height: 30px !important;
  margin: 2px 4px;
  box-sizing: border-box;
  border-color: transparent;
  border-radius: 9px;
  background: var(--panel-soft-color);
  font-size: 12px;
  transition: background-color .16s ease, border-color .16s ease, color .16s ease;
}

.bookmark-list-row.hover-color:hover {
  border-color: var(--accent-soft-color);
  background: var(--accent-soft-color);
}

.bookmark-list-row.search-keyboard-active {
  border-color: var(--accent-color) !important;
  background: var(--accent-soft-color);
  box-shadow: inset 0 0 0 1px var(--accent-color);
}

.legacy-icon {
  width: 20px;
  height: 20px;
  flex: none;
  justify-content: center;
  margin-right: 6px;
  overflow: hidden;
  border-radius: 6px;
  background: var(--panel-color);
  box-shadow: inset 0 0 0 1px var(--border-color);
}
.usage-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 17px;
  height: 15px;
  padding: 0 4px;
  margin-right: 4px;
  box-sizing: border-box;
  border-radius: 8px;
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  vertical-align: 1px;
  background: var(--panel-color);
  color: var(--muted-text-color);
  box-shadow: inset 0 0 0 1px var(--border-color);
}

.usage-badge.tier-bronze {
  background: linear-gradient(135deg, #d4956a, #b06a3c);
  color: #fff;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .25), 0 1px 2px rgba(176, 106, 60, .35);
}

.usage-badge.tier-silver {
  background: linear-gradient(135deg, #b8c4d4, #8595ab);
  color: #fff;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .3), 0 1px 2px rgba(133, 149, 171, .35);
}

.usage-badge.tier-gold {
  background: linear-gradient(135deg, #f5c84c, #e09b18);
  color: #fff;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .35), 0 1px 3px rgba(224, 155, 24, .45);
}

.search-result-mode {
  width: 480px !important;
  min-width: 0 !important;
  padding: 3px 0 8px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  flex-wrap: nowrap;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
}

html[data-window-size-mode="large"] .search-result-mode {
  width: 760px !important;
}

.search-result-empty {
  width: 480px !important;
  margin: 4px;
}

html[data-window-size-mode="large"] .search-result-empty {
  width: 760px !important;
}

.search-result-mode .bookmark-list-row {
  width: calc(100% - 8px) !important;
  height: 38px !important;
  margin: 3px 4px;
}

.row-title {
  white-space: nowrap;
}

.row-meta {
  margin-top: 3px;
  color: var(--muted-text-color);
  font-size: 10px;
  line-height: 1;
  white-space: nowrap;
}

@media (min-width: 840px) {
  .search-result-mode {
    width: min(760px, calc(100vw - 32px)) !important;
  }
}

.drag-cover {
  position: relative;
}

.drag-cover::before {
  content: "";
  display: block;
  position: absolute;
  z-index: 10;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
}
</style>