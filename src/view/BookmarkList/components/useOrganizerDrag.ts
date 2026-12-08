import { reactive, type ComputedRef, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import type { TreeNode } from "../../../../types";
import {
  getBookmarkMoveIndex,
  moveGroupOrder,
  normalizeBookmarkDropIndex,
  type OrganizerGroup
} from "@/util/bookmarkOrganizer";
import { allBookmark, useAppData } from "@/util/useAppData";
import { useMessage } from "@/util/useMessage";

type DragState = {
  type: "" | "bookmark" | "group";
  itemId?: string;
  sourceGroupId?: string;
  groupId?: string;
};

type DropIndicator = {
  type: "" | "bookmark" | "group";
  groupId?: string;
  itemId?: string;
  position?: "before" | "after" | "into";
};

type BookmarkDropInfo = {
  groupId: string;
  rawIndex: number;
};

type GroupDropInfo = {
  groupId: string;
  after: boolean;
};

type OrganizerDragOptions = {
  scrollerRef: Ref<HTMLElement | undefined>;
  groupMap: ComputedRef<Map<string, OrganizerGroup>>;
  orderedGroups: ComputedRef<OrganizerGroup[]>;
  groupOrder: Ref<string[]>;
  pinnedGroupIds: Ref<string[]>;
  persistGroupOrder: () => void;
  persistPinnedGroups: () => void;
  loadAllBookmarks: () => Promise<void>;
};

// 瀑布流整理视图的拖拽控制器：书签跨卡移动、卡片排序、落点指示与边缘自动滚动
export const useOrganizerDrag = (options: OrganizerDragOptions) => {
  const {
    scrollerRef,
    groupMap,
    orderedGroups,
    groupOrder,
    pinnedGroupIds,
    persistGroupOrder,
    persistPinnedGroups,
    loadAllBookmarks
  } = options;
  const { selectStatus } = useAppData();
  const message = useMessage();
  const { t } = useI18n();

  const dragState = reactive<DragState>({ type: "" });
  const dropIndicator = reactive<DropIndicator>({ type: "" });
  let writingBookmark = false;
  let autoScrollDirection = 0;
  let autoScrollFrame = 0;

  const clearDropIndicator = () => {
    dropIndicator.type = "";
    dropIndicator.groupId = undefined;
    dropIndicator.itemId = undefined;
    dropIndicator.position = undefined;
  };

  const stopAutoScroll = () => {
    autoScrollDirection = 0;
    if (autoScrollFrame) {
      cancelAnimationFrame(autoScrollFrame);
      autoScrollFrame = 0;
    }
  };

  const cleanupDrag = () => {
    dragState.type = "";
    dragState.itemId = undefined;
    dragState.sourceGroupId = undefined;
    dragState.groupId = undefined;
    clearDropIndicator();
    stopAutoScroll();
  };

  const updateAutoScroll = (clientY: number) => {
    const scroller = scrollerRef.value;
    if (!scroller) {
      return;
    }
    const rect = scroller.getBoundingClientRect();
    const margin = 54;
    if (clientY < rect.top + margin) {
      autoScrollDirection = -1;
    } else if (clientY > rect.bottom - margin) {
      autoScrollDirection = 1;
    } else {
      autoScrollDirection = 0;
    }
    if (autoScrollDirection && !autoScrollFrame) {
      const step = () => {
        if (!autoScrollDirection) {
          autoScrollFrame = 0;
          return;
        }
        scroller.scrollTop += autoScrollDirection * 12;
        autoScrollFrame = requestAnimationFrame(step);
      };
      autoScrollFrame = requestAnimationFrame(step);
    }
  };

  const setDragData = (event: DragEvent, type: string) => {
    if (!event.dataTransfer) {
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", type);
  };

  // 原生拖拽残影是整行快照，又大又糊会盖住经过的行。
  // 换成自定义小药丸：单行标题、限宽，截图后下一帧即从 DOM 移除（不会真实渲染）。
  const setCompactDragImage = (event: DragEvent, title: string) => {
    if (!event.dataTransfer) {
      return;
    }
    const chip = document.createElement("div");
    chip.className = "drag-image-chip";
    chip.textContent = title;
    document.body.appendChild(chip);
    event.dataTransfer.setDragImage(chip, -6, -6);
    setTimeout(() => chip.remove(), 0);
  };

  const startBookmarkDrag = (event: DragEvent, item: TreeNode, group: OrganizerGroup) => {
    if (selectStatus()) {
      event.preventDefault();
      return;
    }
    dragState.type = "bookmark";
    dragState.itemId = item.id;
    dragState.sourceGroupId = group.id;
    setDragData(event, `bookmark:${item.id}`);
    setCompactDragImage(event, item.title || item.url || "");
  };

  const startGroupDrag = (event: DragEvent, group: OrganizerGroup) => {
    dragState.type = "group";
    dragState.groupId = group.id;
    setDragData(event, `group:${group.id}`);
    setCompactDragImage(event, group.node.title || "");
  };

  const readBookmarkDropInfo = (event: DragEvent): BookmarkDropInfo | null => {
    const target = event.target as HTMLElement;
    const card = target.closest("[data-group-card]") as HTMLElement | null;
    if (!card) {
      return null;
    }
    const groupId = card.dataset.groupCard;
    const group = groupId ? groupMap.value.get(groupId) : undefined;
    if (!groupId || !group) {
      return null;
    }
    const row = target.closest("[data-bookmark-row]") as HTMLElement | null;
    if (row && card.contains(row) && row.dataset.groupId === groupId) {
      const rect = row.getBoundingClientRect();
      const after = event.clientY > rect.top + rect.height / 2;
      return {
        groupId,
        rawIndex: Number(row.dataset.visualIndex ?? 0) + (after ? 1 : 0)
      };
    }
    return {
      groupId,
      rawIndex: group.items.length
    };
  };

  const readGroupDropInfo = (event: DragEvent): GroupDropInfo | null => {
    const target = event.target as HTMLElement;
    const card = target.closest("[data-group-card]") as HTMLElement | null;
    if (!card) {
      return null;
    }
    const groupId = card.dataset.groupCard;
    if (!groupId || groupId === dragState.groupId) {
      return null;
    }
    const rect = card.getBoundingClientRect();
    return {
      groupId,
      after: event.clientY > rect.top + rect.height / 2
    };
  };

  const updateBookmarkIndicator = (event: DragEvent, info: BookmarkDropInfo) => {
    const target = event.target as HTMLElement;
    const card = target.closest("[data-group-card]") as HTMLElement | null;
    const row = target.closest("[data-bookmark-row]") as HTMLElement | null;
    if (row && card?.contains(row)) {
      const rect = row.getBoundingClientRect();
      dropIndicator.position = event.clientY > rect.top + rect.height / 2 ? "after" : "before";
      dropIndicator.itemId = row.dataset.itemId;
    } else {
      dropIndicator.position = "into";
      dropIndicator.itemId = undefined;
    }
    dropIndicator.type = "bookmark";
    dropIndicator.groupId = info.groupId;
  };

  const onDragOver = (event: DragEvent) => {
    if (!dragState.type) {
      return;
    }
    updateAutoScroll(event.clientY);
    if (dragState.type === "bookmark") {
      const info = readBookmarkDropInfo(event);
      if (!info) {
        clearDropIndicator();
        return;
      }
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "move";
      }
      updateBookmarkIndicator(event, info);
      return;
    }
    const info = readGroupDropInfo(event);
    if (!info) {
      clearDropIndicator();
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "move";
    }
    dropIndicator.type = "group";
    dropIndicator.groupId = info.groupId;
    dropIndicator.position = info.after ? "after" : "before";
    dropIndicator.itemId = undefined;
  };

  const writeBookmarkMove = async (itemId: string, sourceGroupId: string, info: BookmarkDropInfo) => {
    if (writingBookmark) {
      return;
    }
    const sourceGroup = groupMap.value.get(sourceGroupId);
    const targetGroup = groupMap.value.get(info.groupId);
    const item = allBookmark[itemId];
    if (!sourceGroup || !targetGroup || !item) {
      return;
    }
    const sourceVisualIndex = sourceGroup.items.findIndex(row => row.id === itemId);
    if (sourceVisualIndex === -1) {
      return;
    }
    const sameFolder = sourceGroupId === targetGroup.id;
    const visualIndex = normalizeBookmarkDropIndex(info.rawIndex, sourceVisualIndex, targetGroup.items.length, sameFolder);
    if (sameFolder && visualIndex === sourceVisualIndex) {
      return;
    }
    writingBookmark = true;
    try {
      const targetChildren = await chrome.bookmarks.getChildren(targetGroup.id);
      const moveIndex = getBookmarkMoveIndex(targetChildren, itemId, visualIndex);
      await chrome.bookmarks.move(itemId, {
        parentId: targetGroup.id,
        index: moveIndex
      });
      await loadAllBookmarks();
      message?.(t("organizerMoveSuccess", { msg: item.title }));
    } catch (error) {
      console.error(error);
      message?.(t("organizerMoveFail"));
    } finally {
      writingBookmark = false;
    }
  };

  const reorderGroup = (info: GroupDropInfo) => {
    if (!dragState.groupId) {
      return;
    }
    const sourcePinned = pinnedGroupIds.value.includes(dragState.groupId);
    const targetPinned = pinnedGroupIds.value.includes(info.groupId);
    if (sourcePinned && targetPinned) {
      pinnedGroupIds.value = moveGroupOrder(pinnedGroupIds.value, dragState.groupId, info.groupId, info.after);
      persistPinnedGroups();
      return;
    }
    if (sourcePinned || targetPinned) {
      return;
    }
    const currentOrder = orderedGroups.value.map(group => group.id);
    groupOrder.value = moveGroupOrder(currentOrder, dragState.groupId, info.groupId, info.after);
    persistGroupOrder();
  };

  const onDrop = (event: DragEvent) => {
    if (!dragState.type) {
      return;
    }
    if (dragState.type === "bookmark") {
      const info = readBookmarkDropInfo(event);
      const itemId = dragState.itemId;
      const sourceGroupId = dragState.sourceGroupId;
      cleanupDrag();
      if (info && itemId && sourceGroupId) {
        event.preventDefault();
        void writeBookmarkMove(itemId, sourceGroupId, info);
      }
      return;
    }
    const info = readGroupDropInfo(event);
    if (info) {
      event.preventDefault();
      reorderGroup(info);
    }
    cleanupDrag();
  };

  const rowDropClass = (item: TreeNode) => {
    if (dropIndicator.type !== "bookmark" || dropIndicator.itemId !== item.id) {
      return "";
    }
    return dropIndicator.position === "before" ? "drop-before" : "drop-after";
  };

  const listDropClass = (group: OrganizerGroup) => {
    return dropIndicator.type === "bookmark" && dropIndicator.groupId === group.id && dropIndicator.position === "into" ? "drop-into" : "";
  };

  const groupDropClass = (group: OrganizerGroup) => {
    if (dropIndicator.type !== "group" || dropIndicator.groupId !== group.id) {
      return "";
    }
    return dropIndicator.position === "before" ? "group-drop-before" : "group-drop-after";
  };

  return {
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
  };
};
